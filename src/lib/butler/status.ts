import "server-only";

import { now as clockNow } from "@/lib/clock";
import { START_DATE, TOTAL_DAYS } from "@/lib/constants";
import type { createAdminClient } from "@/lib/db/admin";
import { loadGame } from "@/lib/db/game";
import { billboard } from "@/lib/db/goalsView";
import { loadLife } from "@/lib/db/life";
import { materializeDay } from "@/lib/db/today";
import { dayIndex, daysLeft, formatClock, localDay } from "@/lib/engine/dates";
import { gridCodes, inPreseason, levelTitle, tickedShare } from "@/lib/engine/game";
import { SKILL_HEX } from "@/lib/life/skills";
import { HOME_LINE, LOCK_LINE } from "@/lib/lines";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * The few numbers a screen outside the app wants: the wallpaper pages, or
 * anything else with a device key. Read with the service-role client for a
 * device, so every query names the owner.
 */
export interface DeviceStatus {
  now: string;
  day: string;
  dayIndex: number;
  daysLeft: number;
  /**
   * One character per day of 1826, from its first: g green (every task
   * ticked), b blue (half or more, a routine counting half; the warm-up's
   * days), r red, p pink (leave), t today, f to come, q leave to come,
   * m sick, n sick to come.
   */
  codes: string;
  /** Today's checklist, by time. */
  list: { done: number; total: number; completion: number; ratio: number; next: { title: string; at: string | null } | null } | null;
  onLeave: boolean;
  /** The leave is sick (a doctor, a cold, recovery): shown in yellow, not pink. */
  sick: boolean;
  /** The line to embody today. */
  quote: string | null;
  rank: { level: number; title: string; rating: number; tier: string; streak: number };
  /** Whether the game (XP, the rating, streaks) has begun. */
  started: boolean;
  /** The main goals, in order, for the home screen's ring: how far along each is, 0 to 1. */
  goals: Array<{ title: string; progress: number; colour: string }>;
  /** Butler's latest unprompted line from the last two hours. */
  butler: { id: string; text: string; at: string } | null;
  /** The wallpapers' fixed lines: under the sigil, and at the foot of the bloom. */
  lines: { lock: string; home: string };
}

export async function deviceStatus(admin: Admin, userId: string, now = clockNow()): Promise<DeviceStatus> {
  const day = localDay(now);
  await materializeDay(admin, userId, day);
  const life = await loadLife(admin, userId);

  const [game, tasksRes, notesRes, lineRes] = await Promise.all([
    loadGame(admin, userId, day, life),
    admin.from("day_tasks").select("title, minutes, start_min, done_at, kind, source").eq("user_id", userId).eq("day", day).order("sort").order("start_min"),
    admin.from("day_notes").select("quote").eq("user_id", userId).eq("day", day).maybeSingle(),
    admin
      .from("butler_messages")
      .select("id, content, created_at")
      .eq("user_id", userId)
      .eq("role", "assistant")
      .eq("proactive", true)
      .gte("created_at", new Date(now.getTime() - 2 * 3_600_000).toISOString())
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const results = new Map(game.history.days.map((d) => [d.day, d]));
  const { codes } = gridCodes(START_DATE, TOTAL_DAYS, day, results, game.leaveDays, { preseasonDone: game.preseason?.done ?? false, marked: game.marked, sick: game.sickDays });
  // In the warm-up, its one list.
  const tasks = inPreseason(day) && game.preseason ? game.preseason.rows : (tasksRes.data ?? []);
  const total = tasks.reduce((s, t) => s + Math.max(1, t.minutes), 0);
  const done = tasks.filter((t) => t.done_at).reduce((s, t) => s + Math.max(1, t.minutes), 0);
  const next = tasks.find((t) => !t.done_at && t.kind !== "target") ?? null;

  return {
    now: now.toISOString(),
    day,
    dayIndex: dayIndex(now),
    daysLeft: daysLeft(now),
    codes,
    list:
      tasks.length > 0
        ? {
            done: tasks.filter((t) => t.done_at).length,
            total: tasks.length,
            completion: total > 0 ? done / total : 0,
            ratio: tickedShare(tasks.map((t) => ({ source: t.source, done: Boolean(t.done_at) }))),
            next: next ? { title: next.title, at: next.start_min === null ? null : formatClock(next.start_min) } : null,
          }
        : null,
    onLeave: game.leaveDays.has(day),
    sick: game.sickDays.has(day),
    quote: notesRes.data?.quote ?? null,
    rank: {
      level: game.level.level,
      title: levelTitle(game.level.level).title,
      rating: game.history.rating,
      tier: game.tier.name,
      streak: game.history.streak,
    },
    started: game.started,
    goals: billboard(life, now.getTime()).main.map((g) => ({
      title: g.title,
      progress: Math.max(0, Math.min(1, g.progress)),
      colour: SKILL_HEX[g.skill ?? ""] ?? "#8A8F98",
    })),
    butler: lineRes.data ? { id: lineRes.data.id, text: lineRes.data.content, at: lineRes.data.created_at ?? now.toISOString() } : null,
    lines: { lock: LOCK_LINE, home: HOME_LINE },
  };
}
