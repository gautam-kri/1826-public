import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { LifeState } from "@/lib/db/life";
import { allRows } from "@/lib/db/paged";
import { dayTotalsBetween, firstChecklistDay, sickDaysOf, preseasonList, type TaskRow } from "@/lib/db/today";
import type { Database } from "@/lib/db/types";
import { addDays, minutesOfDay, type DayString } from "@/lib/engine/dates";
import {
  ACHIEVEMENTS,
  deskRank,
  earnedAchievements,
  GAME_START,
  type DayMark,
  levelFromXp,
  playHistory,
  SKILLS,
  skillLevel,
  tierOf,
  type Achievement,
  type History,
} from "@/lib/engine/game";

type Db = SupabaseClient<Database>;

/**
 * The game's state for the Today, Home and Rank tabs: the history played
 * through the engine, XP and the level, skills, the Desk rank, achievements.
 */

export interface GameState {
  history: History;
  totalXp: number;
  level: ReturnType<typeof levelFromXp>;
  tier: ReturnType<typeof tierOf>;
  liveTier: ReturnType<typeof tierOf>;
  skills: Array<{ key: string; name: string; from: string; xp: number } & ReturnType<typeof skillLevel>>;
  deskXp: number;
  desk: ReturnType<typeof deskRank>;
  earned: Achievement[];
  achievementXp: number;
  leaveDays: Set<DayString>;
  /** Of the leave, the sick days: their own colour. */
  sickDays: Set<DayString>;
  firstDay: DayString | null;
  /** Whether the game has started . */
  started: boolean;
  /** The warm-up's list and whether it is all ticked; null before it. */
  preseason: { rows: TaskRow[]; done: boolean } | null;
  /** Days before the game he gave a colour (day_notes.colour). */
  marked: Map<DayString, DayMark>;
}

/** Every day on leave, as a set. */
export function leaveDaysOf(leave: Array<{ start_day: string; end_day: string }>): Set<DayString> {
  const out = new Set<DayString>();
  for (const l of leave) {
    for (let d = l.start_day; d <= l.end_day; d = addDays(d, 1)) out.add(d);
  }
  return out;
}

export async function loadGame(db: Db, userId: string, today: DayString, life: LifeState): Promise<GameState> {
  const [firstDay, leaveRes, doneRes, preseason, markedRes] = await Promise.all([
    firstChecklistDay(db, userId),
    db.from("vacations").select("*").eq("user_id", userId),
    // Only what was ticked once the game began counts toward it.
    allRows((lo, hi) =>
      db
        .from("day_tasks")
        .select("goal_id, done_at, day")
        .eq("user_id", userId)
        .gte("day", GAME_START)
        .not("done_at", "is", null)
        .order("id")
        .range(lo, hi),
    ),
    preseasonList(db, userId, today),
    db.from("day_notes").select("day, colour").eq("user_id", userId).lt("day", GAME_START).not("colour", "is", null),
  ]);
  const marked = new Map<DayString, DayMark>();
  for (const row of markedRes.data ?? []) if (row.colour) marked.set(row.day, row.colour);
  const leaveDays = leaveDaysOf(leaveRes.data ?? []);
  const sickDays = sickDaysOf(leaveRes.data ?? []);
  const started = today >= GAME_START;
  const from = firstDay && firstDay > GAME_START ? firstDay : GAME_START;
  const totals = firstDay && started ? await dayTotalsBetween(db, userId, from, today) : new Map();
  const history = playHistory({ totals, leave: leaveDays, sick: sickDays, firstDay, today });

  const idToKey = new Map(life.rows.map((r) => [r.id, r.key]));
  const goalTicks: Record<string, number> = {};
  let earlyClear = false;
  for (const t of doneRes.rows) {
    const key = t.goal_id ? idToKey.get(t.goal_id) : null;
    if (key) goalTicks[key] = (goalTicks[key] ?? 0) + 1;
  }
  for (const d of history.days) {
    if (d.colour === "green") {
      const last = totals.get(d.day)?.lastDoneAt;
      if (last && minutesOfDay(new Date(last)) < 18 * 60) earlyClear = true;
    }
  }

  // Achievements depend on the level, which depends on achievements: settle it in two passes.
  const baseLevel = levelFromXp(history.xpFromDays).level;
  const context = {
    history,
    level: baseLevel,
    counters: life.inputs.counters,
    // Things finished, and leave taken, before the game began earn nothing in it.
    funDone: started ? life.fun.rows.filter((f) => f.doneOn && f.doneOn >= GAME_START).length : 0,
    classicsDone: started ? life.classicsDone : 0,
    goalTicks,
    leaves: (leaveRes.data ?? []).filter((l) => l.end_day >= GAME_START && l.kind !== "sick").length,
    anyTick: doneRes.rows.length > 0,
    earlyClear,
  };
  let earned = started ? earnedAchievements(context) : [];
  let achievementXp = earned.reduce((s, a) => s + a.xp, 0);
  const settledLevel = levelFromXp(history.xpFromDays + achievementXp).level;
  if (started && settledLevel !== baseLevel) {
    earned = earnedAchievements({ ...context, level: settledLevel });
    achievementXp = earned.reduce((s, a) => s + a.xp, 0);
  }
  const totalXp = history.xpFromDays + achievementXp;

  const deskXp = (history.skillXp.desk ?? 0) + earned.filter((a) => a.desk).reduce((s, a) => s + a.xp, 0);

  return {
    history,
    totalXp,
    level: levelFromXp(totalXp),
    tier: tierOf(history.rating),
    liveTier: tierOf(history.liveRating),
    skills: SKILLS.map((s) => {
      const xp = s.key === "desk" ? deskXp : (history.skillXp[s.key] ?? 0);
      return { ...s, xp, ...skillLevel(xp) };
    }),
    deskXp,
    desk: deskRank(deskXp),
    earned,
    achievementXp,
    leaveDays,
    sickDays,
    firstDay,
    started,
    preseason,
    marked,
  };
}

export { ACHIEVEMENTS };
