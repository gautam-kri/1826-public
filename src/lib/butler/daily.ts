import "server-only";

import { buildContext } from "@/lib/butler/context";
import { butlerSay } from "@/lib/butler/say";
import type { createAdminClient } from "@/lib/db/admin";
import { formatClock, dayIndex, daysLeft, type DayString } from "@/lib/engine/dates";
import { inPreseason } from "@/lib/engine/game";
import { GAME_START_LABEL } from "@/lib/constants";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * Butler's two daily briefings, from the 15-minute tick: the
 * morning's, at the morning reminder time, with the day's list and its line
 * to embody; the night's, just before lights out, with how the day went and
 * what comes first tomorrow. Each once a day, and only while Butler is on.
 */

/** A briefing this long after its time is no longer worth giving. */
const WINDOW_MIN = 120;
/** The night's briefing comes this long before lights out. */
const NIGHT_BEFORE_MIN = 10;

async function claim(admin: Admin, userId: string, kind: string, day: DayString): Promise<boolean> {
  const { error } = await admin.from("notifications_sent").insert({ user_id: userId, kind, dedupe_key: day });
  return !error;
}

export async function dailyBriefings(
  admin: Admin,
  userId: string,
  settings: { morning_reminder_min: number; sleep_min?: number | null; butler_enabled?: boolean | null },
  now: Date,
  day: DayString,
  nowMin: number,
): Promise<string[]> {
  if (settings.butler_enabled === false) return [];
  const said: string[] = [];
  const preseason = inPreseason(day);

  const morning = settings.morning_reminder_min;
  if (nowMin >= morning && nowMin < morning + WINDOW_MIN && (await claim(admin, userId, "briefing", day))) {
    const snapshot = await buildContext(admin, userId, now);
    const line = await butlerSay(admin, userId, {
      kind: "briefing",
      long: true,
      essential: true,
      title: `Day ${dayIndex(now)} of 1826`,
      facts: preseason
        ? `Give him the morning briefing. It is the warm-up: no routine, just the short list of what to do before ${GAME_START_LABEL}, in any order. Open with today's line to embody, in your own words, then what is left on that list. The day is blue whatever happens; the whole list done turns these days green. Everything you know:\n${snapshot.slice(0, 7000)}`
        : `Give him the morning briefing. Open with today's line to embody, in your own words. Then how big today's list is and the first two or three things on it with their times, any session from a goal on the timeline, classes or deadlines today, and what finishing the day is worth against leaving it red. If he is on leave, say only that and wish him well. Everything you know:\n${snapshot.slice(0, 7000)}`,
      fallback: preseason
        ? `Good morning, sir. Day ${dayIndex(now)} of 1826. The list before ${GAME_START_LABEL} is on Today; no routine until then.`
        : `Good morning, sir. Day ${dayIndex(now)} of 1826, ${daysLeft(now)} days left. The list is on Today; half of it makes the day blue.`,
      url: "/today",
      tag: "briefing",
    });
    if (line) said.push("briefing");
  }

  const lightsOut = settings.sleep_min ?? 1350;
  const night = (lightsOut - NIGHT_BEFORE_MIN + 1440) % 1440;
  // Never past midnight: just after 00:00 it is already the next day, whose night is still to come.
  if (nowMin >= night && nowMin < Math.min(1440, night + WINDOW_MIN) && (await claim(admin, userId, "night", day))) {
    const snapshot = await buildContext(admin, userId, now);
    const line = await butlerSay(admin, userId, {
      kind: "night",
      long: true,
      essential: true,
      title: "The day, summed up",
      facts: preseason
        ? `Sum up his day briefly before lights out at ${formatClock(lightsOut)}: it is the warm-up, so say how much of the list before ${GAME_START_LABEL} is done and what is left (it carries to tomorrow). The day is blue regardless; if the whole list is done, the warm-up's days are green. If tomorrow is ${GAME_START_LABEL}, tell him the full plan starts at 06:30. Then send him to bed. Everything you know:\n${snapshot.slice(0, 7000)}`
        : `Sum up his day honestly before lights out at ${formatClock(lightsOut)}: how much of the list got done and whether the day is blue or red, the rating it moves, the streak, anything he did well, what was left undone (his own tasks carry over; the plan's sessions move on), and the first thing tomorrow. Then send him to bed. Everything you know:\n${snapshot.slice(0, 7000)}`,
      fallback: "That is the day, sir. Whatever is unticked has been noted; tomorrow's list is ready. Lights out.",
      url: "/today",
      tag: "night",
    });
    if (line) said.push("night");
  }

  return said;
}
