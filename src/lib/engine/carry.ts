import { daysBetween, type DayString } from "@/lib/engine/dates";

/**
 * What happens to what was not done. Nothing that matters is lost:
 *
 * - his own tasks and the plan's one-off tasks come back, oldest first, on
 *   the first day with room for them, until they are done;
 * - a sequence (a sprint block: lectures 1 and 2, then 3 and 4…) never
 *   skips ahead: a missed order is done next, everything after it slides a
 *   day, and when the slide would miss the deadline the backlog is crammed
 *   into the days before it;
 * - a goal on the timeline with a finish date doubles up sessions when behind;
 * - what only matters on its day (a routine, a daily drill) is simply missed.
 *
 * Put on a date on purpose ("I'll do it Saturday") stays on that date;
 * dropped on purpose ("forget it") is gone. Pure: the database is read and
 * written in db/today.ts.
 */

/** What a task not done on its day becomes: missed (drop), owed for a week, or owed until done. */
export type Keep = "drop" | "week" | "done";

/** A "week" task stops being owed this many days after it was first due. */
export const WEEK_KEEP_DAYS = 6;

/** The same piece of work on any day: carried, shifted or moved, it keeps its key. */
export const taskKey = (source: string, ref: string): string => `${source}:${ref}`;

const LANE = /^([A-F])@(\d{4}-\d{2}-\d{2})$/;

/** A sprint block's order: lane A to E or the field hour F, and the day the plan first gave it. */
export function laneRef(lane: string, orderDay: DayString): string {
  return `${lane}@${orderDay}`;
}

export function parseLaneRef(ref: string): { lane: string; orderDay: DayString } | null {
  const m = LANE.exec(ref);
  return m ? { lane: m[1], orderDay: m[2] } : null;
}

export interface LedgerRow {
  day: DayString;
  source: string;
  ref: string;
  done: boolean;
  dismissed: boolean;
  pinned: boolean;
}

/** Where every piece of work stands, as seen from one day. */
export interface Ledger {
  done: Set<string>;
  dismissed: Set<string>;
  /** On a later day: moved there on purpose, or already put there. */
  later: Set<string>;
  /** Pinned to this very day (a move to today). */
  pinnedToday: Set<string>;
  /** Ticked on this very day, not pinned: done, and still part of it. */
  doneToday: Set<string>;
  /** The first day each piece of work was put on. */
  since: Map<string, DayString>;
}

export function ledgerOf(rows: LedgerRow[], day: DayString): Ledger {
  const ledger: Ledger = { done: new Set(), dismissed: new Set(), later: new Set(), pinnedToday: new Set(), doneToday: new Set(), since: new Map() };
  for (const r of rows) {
    const key = taskKey(r.source, r.ref);
    if (r.done) ledger.done.add(key);
    if (r.dismissed) ledger.dismissed.add(key);
    if (r.day > day) ledger.later.add(key);
    if (r.day === day && r.pinned) ledger.pinnedToday.add(key);
    if (r.day === day && r.done && !r.pinned) ledger.doneToday.add(key);
    const first = ledger.since.get(key);
    if (first === undefined || r.day < first) ledger.since.set(key, r.day);
  }
  return ledger;
}

/** Still owed, and not already placed somewhere on purpose. */
export function owed(ledger: Ledger, key: string): boolean {
  return !ledger.done.has(key) && !ledger.dismissed.has(key) && !ledger.later.has(key) && !ledger.pinnedToday.has(key);
}

/**
 * Owed, or ticked today: what a queue counts as today's. A day laid out again
 * after a tick keeps the same work, and hands out nothing new in its place.
 */
export function onToday(ledger: Ledger, key: string): boolean {
  return owed(ledger, key) || ledger.doneToday.has(key);
}

/** The day a piece of work was first put on, when that was before `day`: what a carried task says it is from. */
export function carriedSince(ledger: Ledger, key: string, day: DayString): DayString | null {
  const since = ledger.since.get(key);
  return since !== undefined && since < day ? since : null;
}

// ---- Sequences: the sprint blocks -------------------------------------------------------

export interface LaneOrder<T> {
  orderDay: DayString;
  item: T;
}

export interface LaneDay<T> {
  /** What goes in the lane's own block today: the oldest order still owed. */
  block: LaneOrder<T> | null;
  /** Catch-up orders to fit in today's free time. */
  extras: Array<LaneOrder<T>>;
  /** Orders that will not fit in the lane's own blocks before the deadline. */
  behind: number;
}

/**
 * One lane on one day. `orders` is the lane's whole phase in the plan's order;
 * `isOwed` says which are still owed; `laneDays` how many of the days from
 * today to the deadline have the lane's block. Today's block takes the oldest
 * owed order (so nothing is skipped), and `behind` is how many orders the
 * remaining blocks cannot hold; up to `maxExtras` of them are offered today.
 */
export function laneDay<T>(input: {
  orders: Array<LaneOrder<T>>;
  deadline: DayString;
  isLaneDay: boolean;
  laneDays: number;
  isOwed: (o: LaneOrder<T>) => boolean;
  maxExtras: number;
}): LaneDay<T> {
  const { deadline } = input;
  const owedOrders = input.orders.filter((o) => o.orderDay <= deadline && input.isOwed(o)).sort((a, b) => a.orderDay.localeCompare(b.orderDay));
  const behind = Math.max(0, owedOrders.length - input.laneDays);
  // The block takes the oldest owed order; with nothing owed up to today it may work ahead.
  const block = input.isLaneDay ? (owedOrders[0] ?? null) : null;
  const rest = block ? owedOrders.slice(1) : owedOrders;
  // Catch-up takes the oldest owed orders next, in order, as many as the deadline needs.
  const extras = rest.slice(0, Math.min(behind, input.maxExtras));
  return { block, extras, behind };
}

/**
 * How many catch-up blocks a day can take, across all six lanes: a sprint
 * Sunday (no blocks of its own) three, each of the sprint's last days one, and
 * after the deadline two a day until nothing is owed. More would not leave a
 * day anyone could finish.
 */
export const CATCH_UPS = { sunday: 3, lastDays: 1, afterDeadline: 2 } as const;

/**
 * The day's catch-ups: the oldest owed orders across the lanes, at most
 * `limit`; lanes in `first` go before the rest (the applications, whose
 * deadline is the tightest).
 */
export function pickCatchUps<T>(
  byLane: Array<{ lane: string; orders: Array<LaneOrder<T>> }>,
  limit: number,
  first: string[] = [],
): Array<{ lane: string; order: LaneOrder<T> }> {
  const rank = (lane: string) => (first.includes(lane) ? 0 : 1);
  return byLane
    .flatMap(({ lane, orders }) => orders.map((order) => ({ lane, order })))
    .sort((a, b) => rank(a.lane) - rank(b.lane) || a.order.orderDay.localeCompare(b.order.orderDay) || a.lane.localeCompare(b.lane))
    .slice(0, Math.max(0, limit));
}

/** How many days from `from` to `to` inclusive pass `test`. */
export function countDays(from: DayString, to: DayString, test: (d: DayString) => boolean, step: (d: DayString) => DayString): number {
  let n = 0;
  for (let d = from; d <= to; d = step(d)) if (test(d)) n += 1;
  return n;
}

// ---- Goals on the timeline ---------------------------------------------------------------

/**
 * Today's sessions of a campaign: the first ones not done before today, one a
 * day, or more (at most `cap`) when a campaign with a finish date has more
 * sessions left than days.
 */
export function campaignSessionsToday(input: {
  total: number;
  doneBefore: Set<number>;
  mode: "finish" | "steady" | "until_done";
  /** Campaign days from today to its end date, today included; null without an end. */
  daysLeft: number | null;
  cap?: number;
}): number[] {
  const open: number[] = [];
  for (let i = 0; i < input.total; i++) if (!input.doneBefore.has(i)) open.push(i);
  if (open.length === 0) return [];
  let perDay = 1;
  if (input.mode === "finish" && input.daysLeft !== null && input.daysLeft > 0) {
    perDay = Math.max(1, Math.min(input.cap ?? 3, Math.ceil(open.length / input.daysLeft)));
  }
  return open.slice(0, perDay);
}

// ---- One-offs -----------------------------------------------------------------------------

export interface PastTask<T> {
  key: string;
  /** The day it was on. */
  day: DayString;
  /** The day it was first due, when it was carried before. */
  from: DayString | null;
  keep: Keep;
  row: T;
}

export interface Owed<T> {
  key: string;
  from: DayString;
  row: T;
}

/**
 * What is still owed from past days, oldest first: one entry per piece of
 * work, its latest copy, unless it was done, dropped, put on another day, or
 * only mattered on its day.
 */
export function backlogFor<T>(past: Array<PastTask<T>>, ledger: Ledger, day: DayString): Array<Owed<T>> {
  const latest = new Map<string, PastTask<T>>();
  const first = new Map<string, DayString>();
  for (const p of past) {
    if (p.day >= day) continue;
    const start = p.from ?? p.day;
    if (!first.has(p.key) || start < (first.get(p.key) as DayString)) first.set(p.key, start);
    const prev = latest.get(p.key);
    if (!prev || p.day > prev.day) latest.set(p.key, p);
  }
  const out: Array<Owed<T>> = [];
  for (const [key, p] of latest) {
    if (p.keep === "drop" || !owed(ledger, key)) continue;
    const from = first.get(key) ?? p.day;
    if (p.keep === "week" && daysBetween(from, day) > WEEK_KEEP_DAYS) continue;
    out.push({ key, from, row: p.row });
  }
  return out.sort((a, b) => a.from.localeCompare(b.from) || a.key.localeCompare(b.key));
}

// ---- One list across days: the pre-season -------------------------------------------------

export interface ListRow {
  day: DayString;
  source: string;
  ref: string;
  done: boolean;
  dismissed: boolean;
}

/**
 * Several days' rows as one list (the pre-season's): each piece of work
 * once, as the copy where it was ticked, else today's, else its latest up to
 * today. Work dropped for good is left out, and so is work moved to a later
 * day. In the order the work first appeared.
 */
export function onePerKey<T extends ListRow>(rows: T[], today: DayString): T[] {
  const byKey = new Map<string, T[]>();
  for (const r of rows) {
    const key = taskKey(r.source, r.ref);
    const copies = byKey.get(key);
    if (copies) copies.push(r);
    else byKey.set(key, [r]);
  }
  const out: T[] = [];
  for (const copies of byKey.values()) {
    const done = copies.filter((c) => c.done && c.day <= today).sort((a, b) => b.day.localeCompare(a.day))[0];
    if (done) {
      out.push(done);
      continue;
    }
    if (copies.some((c) => c.dismissed)) continue;
    const upToToday = copies.filter((c) => c.day <= today).sort((a, b) => b.day.localeCompare(a.day));
    const latest = upToToday[0];
    if (!latest) continue;
    // Put on a later day on purpose: not on this list.
    if (latest.day < today && copies.some((c) => c.day > today)) continue;
    out.push(latest);
  }
  return out;
}

/** Everything on such a list ticked (and something on it). */
export function allDone(list: ListRow[]): boolean {
  return list.length > 0 && list.every((r) => r.done);
}
