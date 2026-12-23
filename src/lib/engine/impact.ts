import type { DayString } from "@/lib/engine/dates";
import type { Effect } from "@/lib/engine/goals";

/**
 * What leave costs: everything that would have been on the list over
 * those days, added up by goal, with the Desk plan counters it would have
 * moved, the big dated things that will be missed, and how far each campaign
 * slips. Butler turns this into the speech; the numbers come from here.
 */

export interface PlannedTask {
  day: DayString;
  source: string;
  ref: string;
  title: string;
  minutes: number;
  xp: number;
  rootTitle: string | null;
  effects: Effect[];
  /** For a campaign session: which campaign. */
  campaignId?: string | null;
}

export interface LeaveImpact {
  days: number;
  minutes: number;
  xp: number;
  byGoal: Array<{ goal: string; minutes: number; tasks: number }>;
  counters: Record<string, number>;
  /** Things worth naming: boss fights, competitions, deadlines. */
  notable: Array<{ day: DayString; title: string }>;
  /** Campaign sessions that move past the leave: how many days each slips. */
  campaignSlip: Record<string, number>;
}

/** A task big enough to name in the speech. */
const NOTABLE_XP = 40;

export function leaveImpact(planned: PlannedTask[], days: number): LeaveImpact {
  const byGoal = new Map<string, { minutes: number; tasks: number }>();
  const counters: Record<string, number> = {};
  const campaignSlip: Record<string, number> = {};
  const notable: Array<{ day: DayString; title: string }> = [];
  let minutes = 0;
  let xp = 0;

  for (const t of planned) {
    minutes += t.minutes;
    xp += t.xp;
    const goal = t.rootTitle ?? "Other";
    const prev = byGoal.get(goal) ?? { minutes: 0, tasks: 0 };
    byGoal.set(goal, { minutes: prev.minutes + t.minutes, tasks: prev.tasks + 1 });
    for (const e of t.effects) {
      if (e.counter && !e.fromValue) counters[e.counter] = (counters[e.counter] ?? 0) + (e.amount ?? 1);
    }
    if (t.campaignId) campaignSlip[t.campaignId] = (campaignSlip[t.campaignId] ?? 0) + 1;
    if (t.xp >= NOTABLE_XP && t.source === "desk") notable.push({ day: t.day, title: t.title });
  }

  return {
    days,
    minutes,
    xp,
    byGoal: [...byGoal.entries()]
      .map(([goal, v]) => ({ goal, ...v }))
      .sort((a, b) => b.minutes - a.minutes),
    counters,
    notable: notable.sort((a, b) => a.day.localeCompare(b.day)),
    campaignSlip,
  };
}
