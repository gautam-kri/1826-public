import { addDays, daysBetween, type DayString } from "@/lib/engine/dates";

/**
 * The work cap: how many minutes of Desk plan work a day may hold. For the
 * weeks when full days are too much: a fixed amount until a date (once it is
 * known) and any sick days that follow it, then half an hour more every three
 * days until full days again. Work is the career goal's: the plan's blocks,
 * drills, contests and applications, and anything he adds for a career goal.
 * Routines, walks and the hobbies on the timeline are not work. Pure.
 */

export interface WorkCapRule {
  /** The first day the cap holds. */
  from: DayString;
  /** Minutes a day until the climb starts. */
  minutes: number;
  /** Where the climb stops (and stays). */
  rampTo: number;
  /** Minutes added at each step of the climb. */
  stepMinutes: number;
  /** Days between steps. */
  everyDays: number;
  /** The day the low cap lasts until, once known: the climb starts the day after it, and after any sick days that follow. */
  until: DayString | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The rule saved in settings.work_cap, or null when there is none (or it does not parse). */
export function readWorkCap(value: unknown): WorkCapRule | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fallback);
  if (typeof o.from !== "string" || !DAY.test(o.from)) return null;
  const minutes = num(o.minutes, NaN);
  if (!Number.isFinite(minutes)) return null;
  return {
    from: o.from,
    minutes,
    rampTo: Math.max(minutes, num(o.rampTo, minutes)),
    stepMinutes: num(o.stepMinutes, 30),
    everyDays: Math.max(1, Math.round(num(o.everyDays, 3))),
    until: typeof o.until === "string" && DAY.test(o.until) ? o.until : null,
  };
}

/** The day the climb starts: the day after `until`, and after the run of sick days that follows it. */
export function climbStart(rule: WorkCapRule, sick: Set<DayString>): DayString | null {
  if (!rule.until) return null;
  let day = rule.until;
  while (sick.has(addDays(day, 1))) day = addDays(day, 1);
  return addDays(day, 1);
}

/**
 * The day's cap in minutes, or null when the day is not capped (before the
 * rule's first day, or with no rule). A sick day is leave: nothing is due
 * on it, so its cap does not matter.
 */
export function workCapFor(day: DayString, rule: WorkCapRule | null, sick: Set<DayString>): number | null {
  if (!rule || day < rule.from) return null;
  const start = climbStart(rule, sick);
  if (!start || day < start) return rule.minutes;
  const steps = Math.floor(daysBetween(start, day) / rule.everyDays);
  return Math.min(rule.rampTo, rule.minutes + steps * rule.stepMinutes);
}

/** "5 h", "5 h 30 min": a cap as he would say it. */
export function formatCap(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

// ---- Fitting the day's work under the cap ---------------------------------------------------

export interface CapOrder<T> {
  orderDay: DayString;
  item: T;
  minutes: number;
}

export interface CapLane<T> {
  lane: string;
  /** The lane's orders still owed, oldest first. */
  owed: Array<CapOrder<T>>;
  /** Whether the lane can take an order today (its block's slot is free; on Sundays, any lane). */
  available: boolean;
  /** A lane that only follows another: Block D hands in what Block B drew, so D waits for B's order of the same day. */
  after?: string;
}

/**
 * Today's orders under the cap: the lanes' oldest owed orders, oldest
 * first and then in the lanes' order, each taken if it fits what is left of
 * the budget, at most one a lane, so a long block that does not fit today is
 * first in line tomorrow and the short lanes fill what is left. A lane never
 * runs more than `maxAheadDays` ahead of the furthest-behind lane, and a lane
 * that follows another never gets ahead of it.
 */
export function pickUnderCap<T>(lanes: Array<CapLane<T>>, budget: number, maxAheadDays = 3): Array<{ lane: string; order: CapOrder<T> }> {
  const heads = lanes.filter((l) => l.owed.length > 0).map((l) => ({ lane: l, order: l.owed[0] }));
  if (heads.length === 0) return [];
  const oldest = heads.reduce((min, h) => (h.order.orderDay < min ? h.order.orderDay : min), heads[0].order.orderDay);
  const rank = new Map(lanes.map((l, i) => [l.lane, i]));
  heads.sort((a, b) => a.order.orderDay.localeCompare(b.order.orderDay) || (rank.get(a.lane.lane) ?? 0) - (rank.get(b.lane.lane) ?? 0));

  const taken = new Map<string, CapOrder<T>>();
  let left = budget;
  for (const { lane, order } of heads) {
    if (!lane.available) continue;
    if (daysBetween(oldest, order.orderDay) > maxAheadDays) continue;
    if (lane.after) {
      const lead = lanes.find((l) => l.lane === lane.after)?.owed[0];
      if (lead && lead.orderDay <= order.orderDay && taken.get(lane.after) !== lead) continue;
    }
    if (order.minutes > left) continue;
    taken.set(lane.lane, order);
    left -= order.minutes;
  }
  return heads.filter((h) => taken.get(h.lane.lane) === h.order).map((h) => ({ lane: h.lane.lane, order: h.order }));
}
