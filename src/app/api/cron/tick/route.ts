import { NextResponse } from "next/server";

import { now as clockNow } from "@/lib/clock";
import { dailyBriefings } from "@/lib/butler/daily";
import { butlerSay } from "@/lib/butler/say";
import { createAdminClient } from "@/lib/db/admin";
import { loadGame } from "@/lib/db/game";
import { loadLife } from "@/lib/db/life";
import { materializeDay } from "@/lib/db/today";
import { dayIndex, localDay, minutesOfDay, type DayString } from "@/lib/engine/dates";
import { inPreseason } from "@/lib/engine/game";
import { computeNudges, LATE_BEFORE_MIN, type Nudge, type NudgeTask } from "@/lib/engine/nudges";
import { sendPush, type PushTarget } from "@/lib/push/send";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Admin = ReturnType<typeof createAdminClient>;

/**
 * The every-15-minutes tick, driven by an external pinger because
 * Vercel's Hobby cron fires once a day. It lays out today's checklist whether
 * or not the app is opened (a day with no list would still count), sends the
 * morning list, the evening's "what is left" and the late warning on a red
 * day, and gives Butler's briefings. Nothing else is pushed:
 * the wallpaper already shows the time left. What to send comes from pure
 * functions; this only reads, writes and sends.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set." }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "Unauthorized." }, { status: 401 });

  const supabase = createAdminClient();
  const now = clockNow();
  const day = localDay(now);
  const nowMin = minutesOfDay(now);

  // Single user by design, but the tick is written for the general case.
  const { data: settingsRows, error } = await supabase.from("settings").select("*");
  if (error) return NextResponse.json({ error: "Could not read settings." }, { status: 500 });

  const report: Array<Record<string, unknown>> = [];
  for (const settings of settingsRows ?? []) {
    try {
      report.push(await tickUser(supabase, settings, now, day, nowMin));
    } catch (cause) {
      console.error("Tick failed for a user", cause);
      report.push({ userId: settings.user_id, error: String(cause) });
    }
  }
  return NextResponse.json({ ok: true, at: now.toISOString(), day, nowMin, users: report });
}

type SettingsRow = {
  user_id: string;
  butler_enabled?: boolean | null;
  quiet_start_min: number;
  quiet_end_min: number;
  morning_reminder_min: number;
  sleep_min?: number | null;
};

async function tickUser(supabase: Admin, settings: SettingsRow, now: Date, day: DayString, nowMin: number): Promise<Record<string, unknown>> {
  const userId = settings.user_id;

  // The day's list exists from the first tick after midnight.
  await materializeDay(supabase, userId, day);

  const [tasksRes, notesRes, leaveRes, sentRes] = await Promise.all([
    supabase.from("day_tasks").select("title, minutes, start_min, done_at, kind, source").eq("user_id", userId).eq("day", day).order("sort").order("start_min"),
    supabase.from("day_notes").select("quote").eq("user_id", userId).eq("day", day).maybeSingle(),
    supabase.from("vacations").select("id").eq("user_id", userId).lte("start_day", day).gte("end_day", day).limit(1),
    supabase.from("notifications_sent").select("kind, dedupe_key").eq("user_id", userId).gte("sent_at", new Date(now.getTime() - 3 * 86_400_000).toISOString()),
  ]);

  const tasks: NudgeTask[] = (tasksRes.data ?? []).map((t) => ({ title: t.title, minutes: t.minutes, startMin: t.start_min, done: Boolean(t.done_at), kind: t.kind, source: t.source }));
  const onLeave = (leaveRes.data ?? []).length > 0;
  const sleepMin = settings.sleep_min ?? 1350;

  // The streak is only needed for the late warning, and it is the costly read.
  const lateAt = (sleepMin - LATE_BEFORE_MIN + 1440) % 1440;
  let streak = 0;
  if ((nowMin - lateAt + 1440) % 1440 < LATE_BEFORE_MIN) {
    const life = await loadLife(supabase, userId);
    streak = (await loadGame(supabase, userId, day, life)).history.streak;
  }

  const nudges = computeNudges({
    now,
    day,
    nowMin,
    dayIndex: dayIndex(now),
    settings: { quietStartMin: settings.quiet_start_min, quietEndMin: settings.quiet_end_min, morningMin: settings.morning_reminder_min, sleepMin },
    tasks,
    onLeave,
    quote: notesRes.data?.quote ?? null,
    streak,
    preseason: inPreseason(day),
    alreadySent: new Set((sentRes.data ?? []).map((s) => `${s.kind}:${s.dedupe_key}`)),
  });

  // With Butler on, his morning briefing stands in for the morning list.
  const butlerOn = settings.butler_enabled !== false;
  const delivered = await deliver(supabase, userId, butlerOn ? nudges.filter((n) => n.kind !== "morning") : nudges, butlerOn);
  const briefings = await dailyBriefings(supabase, userId, settings, now, day, nowMin);
  return { userId, tasks: tasks.length, nudges: nudges.map((n) => n.kind), delivered, briefings };
}

/** Sends each nudge to every device, then records it so it is not repeated. */
async function deliver(supabase: Admin, userId: string, nudges: Nudge[], butlerOn: boolean): Promise<number> {
  if (nudges.length === 0) return 0;
  const { data: subs } = await supabase.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", userId);
  const targets: PushTarget[] = subs ?? [];
  let delivered = 0;

  for (const nudge of nudges) {
    // Record first: a duplicate push is worse than a missed one, and the
    // unique constraint makes this idempotent across overlapping ticks.
    const { error } = await supabase.from("notifications_sent").insert({ user_id: userId, kind: nudge.kind, dedupe_key: nudge.dedupeKey });
    if (error) continue;

    // In Butler's voice when he is on.
    if (butlerOn) {
      const said = await butlerSay(supabase, userId, {
        kind: nudge.kind,
        essential: true,
        title: nudge.title === "1826" ? "Butler" : nudge.title,
        facts: `A reminder is due (${nudge.kind}): ${nudge.title}. ${nudge.body}`,
        fallback: nudge.body,
        url: nudge.url,
        tag: `reminder-${nudge.kind}`,
      });
      if (said) {
        delivered += 1;
        continue;
      }
    }

    const result = await sendPush(targets, { title: nudge.title, body: nudge.body, url: nudge.url });
    delivered += result.sent;
    if (result.gone.length > 0) await supabase.from("push_subscriptions").delete().in("id", result.gone);
  }
  return delivered;
}
