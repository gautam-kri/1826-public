import "server-only";

import { z } from "zod";

import { claudeAvailable, claudeText, costUsd, logUsage, spentThisMonthUsd, PER_USD } from "@/lib/ai/claude";
import { callJson } from "@/lib/ai/gemini";
import { BUTLER_BRIEFING_RULES, BUTLER_LINE_RULES, BUTLER_PERSONA } from "@/lib/butler/persona";
import type { createAdminClient } from "@/lib/db/admin";
import { BUTLER_CAP } from "@/config/owner";
import { now as clockNow } from "@/lib/clock";
import { formatLocal, localDay, localMidnight, minutesOfDay } from "@/lib/engine/dates";
import { inQuietHours } from "@/lib/engine/nudges";
import { pushToOwner } from "@/lib/push/owner";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * Something Butler says unprompted: a workout, a class, a gap in the day, a briefing. Each becomes one line — written by the model in Butler's voice
 * from plain facts, or the fallback when no model answers — saved as a Butler
 * message (which the app can speak aloud) and pushed.
 */
export interface ButlerEvent {
  /** workout_due, gap, briefing, night, class, reminder… */
  kind: string;
  /** What happened, plainly, for the model to remark on. */
  facts: string;
  /** Said as it is when no model answers. Already in Butler's voice. */
  fallback: string;
  /** Where tapping the notification goes. */
  url: string;
  /** Notification title; "Butler" when not given. */
  title?: string;
  /**
   * Things he asked for, or must not miss (a class, a reminder):
   * past the daily budget of volunteered lines, and through quiet hours.
   */
  essential?: boolean;
  /** Push it (default), or only leave it in the conversation. */
  push?: boolean;
  /** Use the fallback as it is, without asking the model. */
  verbatim?: boolean;
  /** A briefing: up to five sentences rather than one line. */
  long?: boolean;
  actions?: Array<{ action: string; title: string }>;
  data?: Record<string, unknown>;
  /** The notification tag, so a newer line of the same kind replaces the last. */
  tag?: string;
}

export interface Said {
  id: string;
  text: string;
}

const LINE = z.object({ line: z.string().trim().min(1).max(900) });

/** Whether Butler may still think with Claude this month. */
export async function underCap(admin: Admin, userId: string, cap: number): Promise<boolean> {
  if (!claudeAvailable()) return false;
  const spent = await spentThisMonthUsd(admin, userId);
  return spent * PER_USD < cap;
}

/** His standing instructions, for every line and every reply. */
export async function standingInstructions(admin: Admin, userId: string): Promise<string[]> {
  const { data } = await admin
    .from("butler_memories")
    .select("content")
    .eq("user_id", userId)
    .eq("kind", "instruction")
    .order("pinned", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(25);
  return (data ?? []).map((m) => m.content);
}

/** One line in Butler's voice from the facts; the fallback if nothing answers. */
export async function writeLine(
  admin: Admin,
  userId: string,
  event: Pick<ButlerEvent, "kind" | "facts" | "fallback" | "long">,
  cap: number,
): Promise<string> {
  const instructions = await standingInstructions(admin, userId);
  const system = [
    BUTLER_PERSONA,
    event.long ? BUTLER_BRIEFING_RULES : BUTLER_LINE_RULES,
    instructions.length > 0 ? `His standing instructions to you:\n${instructions.map((i) => `- ${i}`).join("\n")}` : null,
  ]
    .filter(Boolean)
    .join("\n\n");
  const user = `It is ${formatLocal(clockNow(), { weekday: "long", hour: "2-digit", minute: "2-digit" })}.\nWhat happened (${event.kind}): ${event.facts}\n\nAn acceptable plain version, if you cannot better it: ${event.fallback}`;

  if (await underCap(admin, userId, cap)) {
    try {
      const { text, model, usage } = await claudeText({ system, user, tier: "fast", maxTokens: event.long ? 450 : 160 });
      await logUsage(admin, userId, { provider: "anthropic", model, job: `line:${event.kind}`, usage, costUsd: costUsd(model, usage) });
      const line = clean(text);
      if (line) return line;
    } catch (cause) {
      console.error("Butler line from Claude failed", cause);
    }
  }

  try {
    const { line } = await callJson(LINE, `${system}\n\nReturn JSON: {"line": string}`, user);
    return clean(line) || event.fallback;
  } catch {
    return event.fallback;
  }
}

/** Quotes, markdown and exclamation marks out; one paragraph. */
function clean(text: string): string {
  return text
    .replace(/^["'“”‘’\s]+|["'“”‘’\s]+$/g, "")
    .replace(/[*_#`]/g, "")
    .replace(/!/g, ".")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 900);
}

/** How many lines Butler has volunteered today (his day). */
async function volunteeredToday(admin: Admin, userId: string, now: Date): Promise<number> {
  const { count } = await admin
    .from("butler_messages")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("proactive", true)
    .gte("created_at", localMidnight(localDay(now)).toISOString())
    .not("event", "in", "(reminder,class,workout_due)");
  return count ?? 0;
}

/**
 * Says it: writes the line, saves it, pushes it. Returns null when Butler is
 * off, over today's budget of volunteered lines, or it is quiet hours and the
 * line can wait — in which case the caller may still do its own plain push.
 */
export async function butlerSay(admin: Admin, userId: string, event: ButlerEvent): Promise<Said | null> {
  const now = clockNow();
  const { data: settings } = await admin
    .from("settings")
    .select("butler_enabled, butler_nudges_per_day, butler_cap, quiet_start_min, quiet_end_min")
    .eq("user_id", userId)
    .maybeSingle();

  if (settings && settings.butler_enabled === false) return null;

  if (!event.essential) {
    if (settings && inQuietHours(minutesOfDay(now), settings.quiet_start_min, settings.quiet_end_min)) return null;
    const budget = settings?.butler_nudges_per_day ?? 12;
    if ((await volunteeredToday(admin, userId, now)) >= budget) return null;
  }

  const text = event.verbatim ? event.fallback : await writeLine(admin, userId, event, settings?.butler_cap ?? BUTLER_CAP);

  const { data: message, error } = await admin
    .from("butler_messages")
    .insert({
      user_id: userId,
      role: "assistant",
      content: text,
      channel: "push",
      proactive: true,
      event: event.kind.slice(0, 40),
      url: event.url,
    })
    .select("id")
    .single();
  if (error || !message) return null;

  if (event.push !== false) {
    const url = `${event.url}${event.url.includes("?") ? "&" : "?"}butler=${message.id}`;
    await pushToOwner(
      admin,
      userId,
      {
        title: event.title ?? "Butler",
        body: text,
        url,
        tag: event.tag ?? `butler-${event.kind}`,
        butler: true,
        ...(event.actions ? { actions: event.actions } : {}),
        ...(event.data ? { data: event.data } : {}),
      },
      { TTL: 6 * 3_600, urgency: event.essential ? "high" : "normal" },
    );
  }

  return { id: message.id, text };
}
