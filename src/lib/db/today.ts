import "server-only";

import { randomUUID } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";

import { LOCALE } from "@/config/owner";
import { nowIso } from "@/lib/clock";
import { GAME_START_LABEL } from "@/lib/constants";
import { ensureSeeded, loadLife, skillOf, type LifeState } from "@/lib/db/life";
import { allRows } from "@/lib/db/paged";
import type { Database, DaySlot, Json, TaskKind, TaskSource, Tables, TablesInsert } from "@/lib/db/types";
import { classesOn, isoWeekday, type ClassSlot } from "@/lib/engine/classes";
import { campaignDays } from "@/lib/engine/campaign";
import {
  allDone,
  backlogFor,
  carriedSince,
  CATCH_UPS,
  campaignSessionsToday,
  countDays,
  laneDay,
  laneRef,
  ledgerOf,
  onePerKey,
  onToday,
  owed,
  parseLaneRef,
  pickCatchUps,
  taskKey,
  type Keep,
  type Ledger,
  type Owed,
  type PastTask,
} from "@/lib/engine/carry";
import { addDays, daysBetween, type DayString } from "@/lib/engine/dates";
import {
  BLOCK_SLOTS,
  DAYS_OFF_FROM,
  dayShape,
  SPRINT_DEADLINE,
  SPRINT_FIRST,
  sprintLanes,
  deskDay,
  deskKeep,
  isSprintLaneDay,
  isOverflowLaneDay,
  LANES,
  LANE_REF_PATTERN,
  OVERFLOW_FIRST,
  OVERFLOW_LAST,
  type DeskDay,
  type DeskTask,
  type TaskTarget,
} from "@/lib/engine/desk";
import { adjustedKcal } from "@/lib/engine/diet";
import { BLUE_AT, countRatio, GAME_START, inPreseason, isCrit, PRESEASON_START, taskXp, type DayTotals } from "@/lib/engine/game";
import type { Effect } from "@/lib/engine/goals";
import { planDay, type Busy, type FixedItem, type FlexibleItem } from "@/lib/engine/plan";
import {
  RAMP_FIRST,
  RAMP_QUEUES,
  RAMP_START,
  RAMP_WHOLE_DAYS,
  rampBudget,
  rampLine,
  rampPicks,
  rampWork,
  RAMP_COUNTED_FROM,
  TRACK_LAYOUT,
  type RampState,
} from "@/lib/engine/ramp";
import { climbStart, formatCap, pickUnderCap, readWorkCap, workCapFor, type CapLane, type WorkCapRule } from "@/lib/engine/workcap";

type Db = SupabaseClient<Database>;
type Routine = Tables<"routines">;
type Campaign = Tables<"campaigns">;
export type TaskRow = Tables<"day_tasks">;

/**
 * Each day's checklist: laid out from the routines, the Desk
 * plan, the campaigns on the timeline and whatever he added, fitted between
 * waking and sleep, and stored so the ticks stay put. A day is laid out again
 * when its stamp changes (a routine or campaign was edited, or this code's
 * plan changed): every tick is kept; only untouched tasks move.
 */

/** Bump when the Desk plan or the way a day is laid out changes. */
export const PLAN_VERSION = "1";

export interface Session {
  title: string;
  minutes: number;
  details: string;
  substeps: string[];
  effects?: Effect[];
}

export interface PlannedTask {
  source: TaskSource;
  ref: string;
  goalId: string | null;
  skill: string | null;
  title: string;
  details: string | null;
  substeps: string[];
  startMin: number | null;
  minutes: number;
  xp: number;
  kind: TaskKind;
  target: TaskTarget | null;
  effects: Effect[];
  campaignId: string | null;
  /** The day it was first due, when it comes back from an earlier day. */
  carriedFrom: DayString | null;
}

export interface PlanContext {
  wakeMin: number;
  sleepMin: number;
  kcalTarget: number;
  /** Leave and sick days. */
  leave: Array<{ start_day: string; end_day: string; reason: string; kind?: string | null }>;
  /** The work cap: a day's Desk plan minutes; null when there is none. */
  workCap: WorkCapRule | null;
  routines: Routine[];
  campaigns: Campaign[];
  classes: ClassSlot[];
  life: LifeState;
}

export interface DayPlanOut {
  tasks: PlannedTask[];
  deferred: Array<{ title: string; minutes: number }>;
  label: string;
  wakeMin: number;
  sleepMin: number;
  leaveReason: string | null;
  /** A sick day (a cold, a bad back, recovery): leave with its own colour. */
  sick: boolean;
  /** The day's work cap in minutes, when there is one. */
  workCap: number | null;
  desk: DeskDay;
}

// ---- Reading JSON columns ----------------------------------------------------------------

const asArray = (v: Json | null | undefined): Json[] => (Array.isArray(v) ? v : []);
const asObject = (v: Json | null | undefined): Record<string, Json | undefined> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, Json | undefined>) : {};

export function readStrings(v: Json | null | undefined): string[] {
  return asArray(v).filter((x): x is string => typeof x === "string");
}

export function readEffects(v: Json | null | undefined): Effect[] {
  return asArray(v)
    .map(asObject)
    .map((o) => ({
      goalId: typeof o.goalId === "string" ? o.goalId : undefined,
      goalKey: typeof o.goalKey === "string" ? o.goalKey : undefined,
      minutes: typeof o.minutes === "number" ? o.minutes : undefined,
      units: typeof o.units === "number" ? o.units : undefined,
      value: typeof o.value === "number" ? o.value : undefined,
      counter: typeof o.counter === "string" ? o.counter : undefined,
      amount: typeof o.amount === "number" ? o.amount : undefined,
      fromValue: o.fromValue === true ? true : undefined,
    }));
}

export function readTarget(v: Json | null | undefined): TaskTarget | null {
  const o = asObject(v);
  if (typeof o.label !== "string") return null;
  return {
    label: o.label,
    unit: typeof o.unit === "string" ? o.unit : undefined,
    max: typeof o.max === "number" ? o.max : undefined,
    min: typeof o.min === "number" ? o.min : undefined,
  };
}

export function readSessions(v: Json | null | undefined): Session[] {
  return asArray(v)
    .map(asObject)
    .filter((o) => typeof o.title === "string")
    .map((o) => ({
      title: o.title as string,
      minutes: typeof o.minutes === "number" ? o.minutes : 30,
      details: typeof o.details === "string" ? o.details : "",
      substeps: readStrings(o.substeps ?? null),
      effects: readEffects(o.effects ?? null),
    }));
}

const clean = (effects: Effect[]): Json =>
  effects.map((e) => Object.fromEntries(Object.entries(e).filter(([, v]) => v !== undefined))) as Json;

// ---- Laying out a day --------------------------------------------------------------------

export function leaveOn(day: DayString, leave: PlanContext["leave"]): string | null {
  return leave.find((l) => l.start_day <= day && day <= l.end_day)?.reason ?? null;
}

/** Whether the day is a sick one: any sick row covers it. */
export function sickOn(day: DayString, leave: PlanContext["leave"]): boolean {
  return leave.some((l) => l.kind === "sick" && l.start_day <= day && day <= l.end_day);
}

/** Every sick day, as a set. */
export function sickDaysOf(leave: Array<{ start_day: string; end_day: string; kind?: string | null }>): Set<DayString> {
  const out = new Set<DayString>();
  for (const l of leave) {
    if (l.kind !== "sick") continue;
    for (let d = l.start_day; d <= l.end_day; d = addDays(d, 1)) out.add(d);
  }
  return out;
}

/** Meals where nothing else says when they are. Soft: a short call may share one. */
function defaultMeals(wakeMin: number): Busy[] {
  const breakfast = Math.max(wakeMin + 60, 480);
  return [
    { startMin: breakfast, endMin: breakfast + 20, label: "Breakfast", soft: true },
    { startMin: 780, endMin: 825, label: "Lunch", soft: true },
    { startMin: 1230, endMin: 1260, label: "Dinner", soft: true },
  ];
}

/** A routine as it is on this day: its weekday's version, or null if it is not on. */
function routineOn(r: Routine, day: DayString) {
  const weekday = isoWeekday(day);
  if (!r.active) return null;
  if (r.every_days) {
    // Every N days from its start (hair oil every three days), whatever the weekday.
    const anchor = r.start_date ?? r.created_at?.slice(0, 10) ?? day;
    if (day < anchor || daysBetween(anchor, day) % r.every_days !== 0) return null;
  } else if (!r.weekdays.includes(weekday)) return null;
  if (r.start_date && day < r.start_date) return null;
  if (r.end_date && day > r.end_date) return null;
  const v = asObject(asObject(r.variants)[String(weekday)] ?? null);
  return {
    title: typeof v.title === "string" ? v.title : r.title,
    details: typeof v.details === "string" ? v.details : r.details,
    substeps: v.substeps ? readStrings(v.substeps) : readStrings(r.substeps),
    minutes: typeof v.minutes === "number" ? v.minutes : r.minutes,
    slot: (typeof v.slot === "string" ? v.slot : r.slot) as DaySlot,
  };
}

export function campaignOn(c: Campaign, day: DayString): boolean {
  if (c.status !== "active") return false;
  if (day < c.start_date) return false;
  if (c.end_date && day > c.end_date) return false;
  return c.weekdays.includes(isoWeekday(day));
}

function goalModel(life: LifeState, goalId: string | null): string | null {
  if (!goalId) return null;
  return life.tree.byId.get(goalId)?.model ?? null;
}

/**
 * The day's checklist, laid out (not saved). `manual` is what he (or Butler)
 * put on the day himself; `backlog` what is still owed from earlier days;
 * `ledger` where every piece of work stands; `campaignDoneBefore` the
 * sessions each campaign finished before today; `dietRecent` the last three
 * days' calories, for the adjusted line; `minimumDay` the Desk stop-loss.
 */
export function planTasks(
  day: DayString,
  ctx: PlanContext,
  opts: {
    manual: TaskRow[];
    backlog?: Array<Owed<TaskRow>>;
    ledger?: Ledger;
    campaignDoneBefore?: Map<string, Set<number>>;
    dietRecent: Array<number | null>;
    minimumDay: boolean;
    tellPartner: boolean;
    /** The reset's work done so far, as of this morning. */
    ramp?: RampState;
  },
): DayPlanOut {
  const ledger = opts.ledger ?? ledgerOf([], day);
  const leaveReason = leaveOn(day, ctx.leave);
  const careerId = (key: string) => ctx.life.keyToId.get(key) ?? null;

  // A Desk task's ref names the day the plan gave it, so a carried copy never
  // collides with the same block on its new day.
  const fromDesk = (t: DeskTask, ref: string = `${t.ref}@${day}`, carriedFrom: DayString | null = null): PlannedTask => ({
    source: "desk",
    ref,
    carriedFrom,
    goalId: careerId(t.goal),
    skill: "desk",
    title: t.title,
    details: t.details,
    substeps: t.substeps,
    startMin: t.startMin,
    minutes: t.minutes,
    xp: t.xp,
    kind: t.kind ?? "task",
    target: t.target ?? null,
    effects: [{ goalKey: t.goal, minutes: t.minutes }, ...t.effects],
    campaignId: null,
  });

  const sick = leaveReason !== null && sickOn(day, ctx.leave);
  if (inPreseason(day)) return preseasonPlan(day, ctx, opts, ledger, leaveReason, sick, fromDesk);

  // The work cap: how much Desk plan work today may hold. Leave has none due.
  const sickDays = sickDaysOf(ctx.leave);
  const cap = leaveReason ? null : workCapFor(day, ctx.workCap, sickDays);
  const capped = cap !== null;

  const placement = ctx.life.rows.find((r) => r.key === "career.placement");
  const signed = Boolean(placement && (placement.done_at || placement.status === "done"));
  const desk: DeskDay = leaveReason
    ? { phase: "none", label: "", tasks: [], busy: [] }
    : deskDay(day, { placementSigned: signed, minimumDay: opts.minimumDay, capped });

  // Work is what serves the career goal, whoever put it on the day: the Desk's
  // tasks, and his own for a career goal. Routines, walks and hobbies are not.
  const isWork = (t: { source: string; skill: string | null; goalId: string | null }) =>
    t.source === "desk" || t.skill === "desk" || (t.goalId !== null && skillOf(ctx.life.tree, t.goalId) === "desk");

  const wakeMin = desk.wakeMin ?? ctx.wakeMin;
  const sleepMin = desk.sleepMin ?? ctx.sleepMin;
  const busy: Busy[] = desk.busy.length > 0 ? [...desk.busy] : defaultMeals(wakeMin);
  if (!leaveReason) {
    for (const c of classesOn(ctx.classes, day)) busy.push({ startMin: c.startMin, endMin: c.endMin, label: c.course });
  }

  const fixed: FixedItem<PlannedTask>[] = [];
  const flexible: FlexibleItem<PlannedTask>[] = [];
  // A target is the whole day's business (calories): on the list, not on the clock.
  const allDay: PlannedTask[] = [];

  const isLane = (ref: string) => (LANES as readonly string[]).includes(ref);
  // Under the cap the evening's mental maths waits to see whether the day has room left.
  let eveningDrill: DeskTask | null = null;
  // An item of the reset's queues, wherever it lands: its key stays, and it says since when it has waited.
  const fromQueue = (t: DeskTask): PlannedTask => fromDesk(t, t.ref, carriedSince(ledger, taskKey("desk", t.ref), day));
  const open = (t: DeskTask) => onToday(ledger, taskKey("desk", t.ref));
  for (const t of desk.tasks) {
    if (desk.phase === "sprint" && isLane(t.ref)) continue; // the blocks follow their sequence, below
    // Moved to another day, or dropped. One already ticked today keeps its place when the day is laid out again.
    if (!onToday(ledger, taskKey("desk", `${t.ref}@${day}`))) continue;
    // A term slot fed by a queue: as many of its next items as the slot holds, one after the other.
    if (t.queue) {
      const next: DeskTask[] = [];
      let used = 0;
      for (const q of RAMP_QUEUES[t.queue].filter(open)) {
        if (used + q.minutes > t.minutes + QUEUE_SLACK) break;
        next.push(q);
        used += q.minutes;
      }
      if (next.length > 0) {
        let at = t.startMin;
        for (const q of next) {
          if (at !== null) {
            fixed.push({ item: { ...fromQueue(q), startMin: at }, startMin: at, minutes: q.minutes });
            at += q.minutes;
          } else flexible.push({ item: fromQueue(q), minutes: q.minutes, slot: t.slot ?? "any", priority: 4 });
        }
        continue;
      }
    }
    if (capped && t.ref === "MM_PM") {
      eveningDrill = t;
      continue;
    }
    if (dayShape(day).skipRefs?.includes(t.ref)) continue; // the light day leaves its evening maths out
    const task = fromDesk(t);
    if (t.startMin !== null) fixed.push({ item: task, startMin: t.startMin, minutes: t.minutes });
    // In the reset a dated task of a subject goes straight after that subject's own.
    else flexible.push({ item: task, minutes: t.minutes, slot: t.slot ?? "any", priority: desk.phase === "ramp" && t.track ? TRACK_LAYOUT[t.track].priority - 0.05 : 4 });
  }

  // The reset: the day's work from its queues, each in order, nothing skipped, held to the day's hours.
  let rampLabel: string | null = null;
  if (!leaveReason && desk.phase === "ramp") {
    // A day written out in full: nothing without a time goes before it starts.
    const whole = RAMP_WHOLE_DAYS[day];
    if (whole) busy.push({ startMin: wakeMin + 10, endMin: whole.from, label: "Before the new plan" });
    const budget = rampBudget(day, opts.ramp ?? RAMP_START, (d) => leaveOn(d, ctx.leave) !== null);
    const dated = desk.tasks.filter((t) => onToday(ledger, taskKey("desk", `${t.ref}@${day}`)));
    // A queue's item keeps its ref whatever day it lands on; the ones that are only of their day carry it.
    const ownRef = (t: DeskTask) => t.ref.startsWith("R-") || t.ref.includes("@");
    const picks = rampPicks(day, budget, dated, open).filter((t) => ownRef(t) || onToday(ledger, taskKey("desk", `${t.ref}@${day}`)));
    picks.forEach((t, i) => {
      // Each subject keeps its order: the lecture after its problems, session 11 after session 10.
      const before = picks.slice(0, i).reverse().find((x) => x.track === t.track);
      flexible.push({
        item: ownRef(t) ? fromQueue(t) : fromDesk(t),
        minutes: t.minutes,
        slot: t.slot ?? "any",
        priority: (t.track ? TRACK_LAYOUT[t.track].priority : 4) - i * 0.001,
        key: `desk:${t.ref}`,
        after: before ? `desk:${before.ref}` : undefined,
      });
    });
    rampLabel = rampLine(day, budget, rampWork([...dated, ...picks]));
  }

  // Under the cap, the owed one-offs that are work and fit today; the rest wait for a day with room.
  let backlogAllowed: Set<string> | null = null;
  let capLabel: string | null = null;

  if (capped && !leaveReason && day >= SPRINT_FIRST) {
    // What today holds anyway: its dated Desk work, the stop-loss call, his own work.
    const workIn = (items: Array<{ item: PlannedTask; minutes: number }>) => items.filter((x) => isWork(x.item)).reduce((s, x) => s + x.minutes, 0);
    let budget =
      cap -
      workIn(fixed) -
      workIn(flexible) -
      (opts.tellPartner ? 10 : 0) -
      opts.manual.filter((m) => isWork({ source: m.source, skill: m.skill, goalId: m.goal_id })).reduce((s, m) => s + m.minutes, 0);
    backlogAllowed = new Set();
    for (const b of opts.backlog ?? []) {
      if (!isWork({ source: b.row.source, skill: b.row.skill, goalId: b.row.goal_id })) continue;
      if (b.row.minutes > budget) continue;
      backlogAllowed.add(b.key);
      budget -= b.row.minutes;
    }

    const afterDeadline = day > SPRINT_DEADLINE;
    const sunday = desk.phase === "sprint" && isoWeekday(day) === 7;
    const lanes = laneOrders(true);
    // A slot is taken by the day's dated tasks and by his own timed ones (a pinned task at 07:20).
    const taken = [
      ...fixed.map((f) => ({ startMin: f.startMin, minutes: f.minutes })),
      ...opts.manual.filter((m) => m.start_min !== null).map((m) => ({ startMin: m.start_min as number, minutes: m.minutes })),
    ];
    const slotFree = (start: number, minutes: number) => !taken.some((f) => f.minutes > 0 && f.startMin < start + minutes && start < f.startMin + f.minutes);
    const capLanes: Array<CapLane<LaneItem>> = LANES.map((lane) => {
      const owedOrders = lanes[lane]
        .filter((o) => owed(ledger, taskKey("desk", laneRef(lane, o.orderDay))))
        .map((o) => ({ orderDay: o.orderDay, item: o, minutes: o.item.minutes }));
      const head = owedOrders[0];
      // On a block day a lane works in its own block, if the plan has one today and nothing else holds its slot.
      const ownBlock = desk.phase === "sprint" && !sunday && desk.tasks.some((t) => t.ref === lane);
      const available =
        (!opts.minimumDay || lane === "A") &&
        (afterDeadline || sunday || (ownBlock && head !== undefined && slotFree(BLOCK_SLOTS[lane].start, head.minutes)));
      return { lane, owed: owedOrders, available, after: lane === "D" ? "B" : undefined };
    });
    // A Sunday keeps its afternoon off: one order at most, in the morning.
    const picks = pickUnderCap(capLanes, sunday ? Math.min(budget, SUNDAY_WORK_MIN) : budget).slice(0, sunday ? 1 : afterDeadline ? CATCH_UPS.afterDeadline : LANES.length);
    for (const { lane, order } of picks) {
      const spec = order.item;
      const task = fromDesk(spec.item, laneRef(lane, spec.orderDay), spec.orderDay < day ? spec.orderDay : null);
      budget -= order.minutes;
      if (afterDeadline) {
        flexible.push({ item: { ...task, title: `Catch-up · ${task.title}`.slice(0, 200), startMin: null }, minutes: order.minutes, minMinutes: 60, slot: "any", priority: 3.6 });
        if (spec.companion) allDay.push({ ...fromDesk(spec.companion, `${spec.companion.ref}@${spec.orderDay}`), startMin: null });
        continue;
      }
      const start = sunday ? SUNDAY_WORK_START : BLOCK_SLOTS[lane].start;
      fixed.push({ item: { ...task, startMin: start }, startMin: start, minutes: order.minutes });
      if (spec.companion) {
        const after = start + order.minutes;
        fixed.push({ item: { ...fromDesk(spec.companion, `${spec.companion.ref}@${spec.orderDay}`), startMin: after }, startMin: after, minutes: 0 });
      }
      if (sunday) {
        // The review, the scan and the afternoon off move after the morning's work.
        let at = start + order.minutes + 10;
        for (const ref of ["REVIEW", "SCAN", "OFF"]) {
          const f = fixed.find((x) => x.item.source === "desk" && x.item.ref === `${ref}@${day}`);
          if (!f || f.startMin >= at) continue;
          f.startMin = at;
          f.item = { ...f.item, startMin: at };
          at += Math.max(15, f.minutes);
        }
      }
    }
    if (eveningDrill && eveningDrill.minutes <= budget && eveningDrill.startMin !== null) {
      fixed.push({ item: fromDesk(eveningDrill), startMin: eveningDrill.startMin, minutes: eveningDrill.minutes });
      budget -= eveningDrill.minutes;
    }

    const rule = ctx.workCap!;
    const climb = climbStart(rule, sickDays);
    const climbing = climb !== null && day >= climb;
    const why = !climbing ? " a day" : cap < rule.rampTo ? ` today, climbing back to ${formatCap(rule.rampTo)}` : " a day";
    capLabel =
      desk.phase === "sprint"
        ? sunday
          ? `${SPRINT_NAME} · Sunday: the review, an afternoon off · ${formatCap(cap)} of work at most`
          : `${SPRINT_NAME} · ${formatCap(cap)} of work${why}`
        : `${desk.label} · ${formatCap(cap)} of work at most`;
  } else if (!leaveReason && day >= SPRINT_FIRST && day < RAMP_FIRST) {
    // (Once the reset starts it replaces the sprint's blocks; what they still owed is not carried.)
    // The sprint's blocks are sequences: today's block takes the oldest order still
    // owed, so nothing is skipped. Days off in the sprint push the blocks' last
    // orders into the overflow week, one block day each, up to its seven;
    // applications (lane E) stay in the sprint's month. What cannot be
    // held by then is crammed into Sundays and the last days; after the deadline
    // whatever is left comes back like any one-off until it is done.
    const lanes = laneOrders(false);
    const shape = dayShape(day);
    const step = (d: DayString) => addDays(d, 1);
    const onLeave = (d: DayString) => leaveOn(d, ctx.leave) !== null;
    const daysOff = countDays(DAYS_OFF_FROM, SPRINT_DEADLINE, (d) => isSprintLaneDay(d) && onLeave(d), step);
    const overflowDays = countDays(OVERFLOW_FIRST, OVERFLOW_LAST, isOverflowLaneDay, step);
    const deadlineOf = (lane: string) => (lane === "E" ? SPRINT_DEADLINE : OVERFLOW_LAST);
    // Block days left before a lane's deadline: the sprint's, then the overflow days its days off bought.
    const capacity = (lane: string) => {
      if (lane === "E") return countDays(day, SPRINT_DEADLINE, (d) => isSprintLaneDay(d) && !onLeave(d), step);
      if (day <= SPRINT_DEADLINE) {
        return countDays(day, SPRINT_DEADLINE, (d) => isSprintLaneDay(d) && !onLeave(d), step) + Math.min(daysOff, overflowDays);
      }
      return countDays(day, OVERFLOW_LAST, (d) => isOverflowLaneDay(d) && !onLeave(d), step);
    };
    const lastDays = (day <= SPRINT_DEADLINE && daysBetween(day, SPRINT_DEADLINE) <= 3) || (day > SPRINT_DEADLINE && day <= OVERFLOW_LAST && daysBetween(day, OVERFLOW_LAST) <= 3);
    const blockDay = desk.phase === "sprint" && desk.tasks.some((t) => isLane(t.ref));
    const anyAfter = LANES.some((lane) => day > deadlineOf(lane));
    // A day holds only so much catch-up, whichever lanes it comes from (CATCH_UPS); single days can have their own (DAY_SHAPES).
    const limit = shape.catchUps ?? (blockDay ? (lastDays ? CATCH_UPS.lastDays : 0) : day <= OVERFLOW_LAST ? CATCH_UPS.sunday : 0);
    const shaped = (lane: string, order: { orderDay: DayString; item: DeskTask }, catchUp: boolean): PlannedTask => {
      const t = fromDesk(order.item, laneRef(lane, order.orderDay), order.orderDay < day ? order.orderDay : null);
      return catchUp ? { ...t, title: `Catch-up · ${t.title}`.slice(0, 200), startMin: null } : t;
    };
    // His own timed tasks hold their slot (a dentist at 07:20): that lane's block sits the day out.
    const ownTimed = opts.manual.filter((m) => m.start_min !== null && m.minutes > 0);
    const slotFree = (start: number, minutes: number) => !ownTimed.some((m) => (m.start_min as number) < start + minutes && start < (m.start_min as number) + m.minutes);
    const owesB = (orderDay: DayString) => owed(ledger, taskKey("desk", laneRef("B", orderDay)));
    const offered: Array<{ lane: string; orders: Array<{ orderDay: DayString; item: DeskTask }> }> = [];
    let bToday: DayString | null = null;
    for (const lane of LANES) {
      const isOwed = (o: { orderDay: DayString }) => owed(ledger, taskKey("desk", laneRef(lane, o.orderDay)));
      if (day > deadlineOf(lane)) {
        offered.push({ lane, orders: lanes[lane].filter(isOwed).slice(0, CATCH_UPS.afterDeadline) });
        continue;
      }
      const found = desk.phase === "sprint" ? desk.tasks.find((t) => t.ref === lane) : undefined;
      const block = found && found.startMin !== null && !shape.skipLanes?.includes(lane) && slotFree(found.startMin, found.minutes) ? found : undefined;
      const plan = laneDay({ orders: lanes[lane], deadline: SPRINT_DEADLINE, isLaneDay: Boolean(block), laneDays: capacity(lane), isOwed, maxExtras: limit });
      if (plan.block && block && block.startMin !== null) {
        fixed.push({ item: { ...shaped(lane, plan.block, false), startMin: block.startMin, minutes: block.minutes, xp: block.xp }, startMin: block.startMin, minutes: block.minutes });
        if (lane === "B") bToday = plan.block.orderDay;
      }
      // Block D hands in what Block B drew: a D catch-up waits for B's order of its day.
      // Catch-up is for work already due: what is dated after today waits for its day. A block day
      // only has gaps between its blocks, so it takes nothing longer than one of them can hold.
      const maxMinutes = shape.catchUpMaxMinutes ?? (blockDay ? BLOCK_DAY_CATCH_UP_MAX : undefined);
      const extras = plan.extras
        .filter((o) => o.orderDay <= day)
        .filter((o) => maxMinutes === undefined || o.item.minutes <= maxMinutes)
        .filter((o) => lane !== "D" || !owesB(o.orderDay) || bToday === o.orderDay);
      offered.push({ lane, orders: extras });
    }
    // Applications first: their deadline is the sprint's last day, the rest can run into the overflow week.
    const catchUps = pickCatchUps(offered, Math.max(limit, anyAfter ? CATCH_UPS.afterDeadline : 0), ["E"]);
    for (const { lane, order } of catchUps) {
      // A catch-up keeps at least three quarters of its block (an hour at least), or waits for a day with room.
      const minMinutes = Math.min(order.item.minutes, Math.max(60, Math.round(order.item.minutes * 0.75)));
      flexible.push({ item: shaped(lane, order, true), minutes: order.item.minutes, minMinutes, slot: "any", priority: day > deadlineOf(lane) ? 3.6 : 4.6 });
    }
    // A Sunday that has to cram gives up its afternoon off.
    if (catchUps.length > 0 && day <= OVERFLOW_LAST) {
      const off = (t: { item: PlannedTask }) => t.item.source === "desk" && t.item.ref === `OFF@${day}`;
      for (const list of [fixed, flexible] as Array<Array<{ item: PlannedTask }>>) {
        for (let i = list.length - 1; i >= 0; i--) if (off(list[i])) list.splice(i, 1);
      }
    }
  }
  if (opts.tellPartner && !leaveReason) {
    flexible.push({
      item: {
        source: "desk",
        ref: `STOPLOSS@${day}`,
        goalId: careerId("career"),
        skill: "desk",
        title: "Stop-loss: tell someone about the two red days",
        details: "Two red days in a row means a minimum day (mental maths and Block A only), then you tell your accountability partner. One red day is variance; two is a pattern.",
        substeps: ["Call or message them", "Say what happened and what tomorrow looks like"],
        startMin: null,
        minutes: 10,
        xp: 10,
        kind: "task",
        target: null,
        effects: [],
        campaignId: null,
        carriedFrom: null,
      },
      minutes: 10,
      slot: "morning",
      priority: 5,
    });
  }

  for (const r of ctx.routines) {
    if (leaveReason && !r.on_leave) continue;
    const v = routineOn(r, day);
    if (!v) continue;
    let title = v.title;
    let target = readTarget(r.target);
    if (r.kind === "target" && target?.unit === "kcal") {
      const { target: kcal } = adjustedKcal(ctx.kcalTarget, opts.dietRecent);
      title = title.replace("{kcal}", kcal.toLocaleString(LOCALE));
      target = { ...target, max: kcal };
    }
    const model = goalModel(ctx.life, r.goal_id);
    // A number entered for a measured goal (the Sunday weigh-in) is its new reading.
    const effects: Effect[] = !r.goal_id
      ? []
      : model === "metric" && r.kind !== "task"
        ? [{ goalId: r.goal_id, fromValue: true }]
        : [{ goalId: r.goal_id, minutes: v.minutes, ...(model === "count" ? { units: 1 } : {}) }];
    const task: PlannedTask = {
      source: "routine",
      ref: r.id,
      goalId: r.goal_id,
      skill: skillOf(ctx.life.tree, r.goal_id),
      title,
      details: v.details,
      substeps: v.substeps,
      startMin: r.at_min,
      minutes: v.minutes,
      xp: taskXp(v.minutes, r.xp),
      kind: r.kind,
      target,
      effects,
      campaignId: null,
      carriedFrom: null,
    };
    const key = r.key ?? undefined;
    if (r.kind === "target") allDay.push({ ...task, startMin: null });
    else if (r.at_min !== null) fixed.push({ item: task, startMin: r.at_min, minutes: v.minutes, key });
    else
      flexible.push({
        item: task,
        minutes: v.minutes,
        slot: v.slot,
        priority: 4.5 - r.sort * 0.01,
        allowSoft: v.minutes <= 20,
        key,
        // A shower after the workout.
        after: r.after_key ?? undefined,
      });
  }

  if (!leaveReason) {
    for (const c of ctx.campaigns) {
      if (!campaignOn(c, day)) continue;
      const sessions = readSessions(c.sessions);
      const today = campaignSessionsToday({
        total: sessions.length,
        doneBefore: opts.campaignDoneBefore?.get(c.id) ?? new Set(Array.from({ length: c.next_index }, (_, i) => i)),
        mode: c.mode,
        daysLeft: c.end_date ? campaignDays(day, c.end_date, c.weekdays, 400).length : null,
      });
      for (const [k, index] of today.entries()) {
      const session = sessions[index];
      if (!session) continue;
      const minutes = session.minutes || c.minutes;
      // A session aimed at one part of the goal counts there; otherwise toward the goal itself.
      const aimed = session.effects?.map((e) => e.goalId ?? (e.goalKey ? ctx.life.keyToId.get(e.goalKey) : undefined)).find((id) => id && ctx.life.tree.byId.has(id));
      const part = aimed ?? c.goal_id;
      const effects: Effect[] = session.effects?.some((e) => e.goalId && e.minutes)
        ? session.effects
        : [{ goalId: c.goal_id, minutes }, ...(session.effects ?? [])];
      flexible.push({
        item: {
          source: "campaign",
          ref: `${c.id}:${index}`,
          goalId: part,
          skill: skillOf(ctx.life.tree, c.goal_id),
          title: session.title,
          details: [`${c.title}: session ${index + 1} of ${sessions.length}.`, session.details].filter(Boolean).join("\n\n"),
          substeps: session.substeps,
          startMin: null,
          minutes,
          xp: taskXp(minutes),
          kind: "task",
          target: null,
          effects,
          campaignId: c.id,
          carriedFrom: null,
        },
        minutes,
        minMinutes: Math.min(15, minutes),
        // A short session may share a meal, like any task of 20 minutes or less (four chords at lunch).
        allowSoft: minutes <= 20,
        slot: c.slot,
        priority: (c.mode === "finish" ? 2 : 1) - k * 0.01,
      });
      }
    }
  }

  for (const m of opts.manual) {
    const task = fromRow(m, m.carried_from);
    if (m.start_min !== null || m.done_at) fixed.push({ item: task, startMin: m.start_min ?? wakeMin, minutes: m.minutes });
    else flexible.push({ item: task, minutes: m.minutes, slot: "any", priority: 3 });
  }

  // What is still owed from earlier days, oldest first, wherever today has room;
  // what does not fit waits for the next day with room.
  for (const [i, b] of (opts.backlog ?? []).entries()) {
    const m = b.row;
    if (leaveReason) break;
    // In the reset the queues are the Desk's work: the sprint's leftovers are not carried into it.
    if (desk.phase === "ramp" && m.source === "desk") continue;
    // Under the cap, owed work that does not fit today waits for a day with room.
    if (backlogAllowed && isWork({ source: m.source, skill: m.skill, goalId: m.goal_id }) && !backlogAllowed.has(b.key)) continue;
    flexible.push({
      item: { ...fromRow(m, b.from), startMin: null },
      minutes: m.minutes,
      slot: "any",
      priority: 3.6 - i * 0.001,
    });
  }

  // One copy of each piece of work a day, whichever way it arrived (a boss's pass
  // mark laid with the boss and owed from an earlier day is still one task).
  const seen = new Set<string>();
  const first = <X extends { item: PlannedTask }>(x: X) => {
    const key = taskKey(x.item.source, x.item.ref);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  const uniqueFixed = fixed.filter(first);
  const uniqueFlexible = flexible.filter(first);
  const uniqueAllDay = allDay.filter((t) => first({ item: t }));

  const plan = planDay({ wakeMin, sleepMin, busy, fixed: uniqueFixed, flexible: uniqueFlexible });
  const placed = plan.placed.map((p) => {
    const t = p.item;
    if (p.minutes === t.minutes) return { ...t, startMin: p.startMin };
    // A session shrunk to fit: its minutes, XP and effect shrink with it.
    return {
      ...t,
      startMin: p.startMin,
      minutes: p.minutes,
      xp: taskXp(p.minutes),
      effects: t.effects.map((e) => (e.minutes !== undefined && !e.counter ? { ...e, minutes: p.minutes } : e)),
    };
  });
  const tasks = [...uniqueAllDay, ...placed];

  return {
    tasks,
    deferred: plan.deferred.map((t) => ({ title: t.title, minutes: t.minutes })),
    label: leaveReason ? `${sick ? "Sick" : "On leave"}: ${leaveReason}` : (rampLabel ?? capLabel ?? desk.label),
    wakeMin,
    sleepMin,
    leaveReason,
    sick,
    workCap: cap,
    desk,
  };
}

/** A saved row as a task to lay out again. */
function fromRow(m: TaskRow, carriedFrom: DayString | null): PlannedTask {
  return {
    source: m.source,
    ref: m.ref,
    goalId: m.goal_id,
    skill: m.skill,
    title: m.title,
    details: m.details,
    substeps: readStrings(m.substeps),
    startMin: m.start_min,
    minutes: m.minutes,
    xp: m.xp,
    kind: m.kind,
    target: readTarget(m.target),
    effects: readEffects(m.effects),
    campaignId: null,
    carriedFrom,
  };
}

/**
 * A day of the warm-up: no routine, no drills, no sessions, no clock. One
 * short list of what to do before the game starts: his own,
 * what is still owed, and the Desk plan's one-offs for the rest of the
 * pre-season, all of it shown from the first day.
 */
function preseasonPlan(
  day: DayString,
  ctx: PlanContext,
  opts: { manual: TaskRow[]; backlog?: Array<Owed<TaskRow>> },
  ledger: Ledger,
  leaveReason: string | null,
  sick: boolean,
  fromDesk: (t: DeskTask, ref?: string, carriedFrom?: DayString | null) => PlannedTask,
): DayPlanOut {
  const tasks: PlannedTask[] = [];
  const seen = new Set<string>();
  const add = (t: PlannedTask) => {
    const key = taskKey(t.source, t.ref);
    if (seen.has(key)) return;
    seen.add(key);
    tasks.push({ ...t, startMin: null });
  };
  for (const m of opts.manual) add(fromRow(m, m.carried_from));
  for (const b of opts.backlog ?? []) add(fromRow(b.row, b.from));
  if (!leaveReason) {
    for (let d = day; d < GAME_START; d = addDays(d, 1)) {
      for (const t of deskDay(d).tasks) {
        if (deskKeep(t.ref) === "drop") continue; // the daily drill waits for the sprint
        const ref = `${t.ref}@${d}`;
        if (owed(ledger, taskKey("desk", ref))) add(fromDesk(t, ref));
      }
    }
  }
  const label = leaveReason ? `${sick ? "Sick" : "On leave"}: ${leaveReason}` : `Before ${GAME_START_LABEL}: no routine, just the short list`;
  return { tasks, deferred: [], label, wakeMin: ctx.wakeMin, sleepMin: ctx.sleepMin, leaveReason, sick, workCap: null, desk: { phase: "warmup", label, tasks: [], busy: [] } };
}

/** One of the sprint's orders: the task, and what is laid with it (a boss fight's pass mark). */
interface LaneItem {
  orderDay: DayString;
  item: DeskTask;
  companion?: DeskTask;
}

/** The longest catch-up a sprint block day can fit between its blocks (an applications or field hour). */
const BLOCK_DAY_CATCH_UP_MAX = 75;

/** A capped Sunday's morning: at most this much of the lanes' work, from this time. */
const SUNDAY_WORK_MIN = 180;
const SUNDAY_WORK_START = 9 * 60 + 30;

/** How far a queue's items may run past the term slot they go into: a lecture and its problems, 65 minutes, in an hour. */
const QUEUE_SLACK = 5;

/** The sprint's month, as the day's line names it. */
const SPRINT_NAME = new Date(`${SPRINT_FIRST}T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });

const lanesMemo = new Map<boolean, Record<string, LaneItem[]>>();

/** The sprint's blocks as sequences of orders, from the Desk plan (built once each way); capped, with the bosses and sheets in them. */
function laneOrders(capped: boolean): Record<string, LaneItem[]> {
  let out = lanesMemo.get(capped);
  if (!out) {
    const lanes = sprintLanes({ capped });
    out = {};
    for (const lane of LANES) out[lane] = lanes[lane].map((o) => ({ orderDay: o.orderDay, item: o.task, companion: o.companion }));
    lanesMemo.set(capped, out);
  }
  return out;
}

// ---- Loading what the layout needs ----------------------------------------------------------

export async function loadPlanContext(db: Db, userId: string, life?: LifeState): Promise<PlanContext & { planRev: number }> {
  const [settingsRes, routinesRes, campaignsRes, classesRes, leaveRes, lifeState] = await Promise.all([
    db.from("settings").select("*").eq("user_id", userId).maybeSingle(),
    db.from("routines").select("*").eq("user_id", userId).eq("active", true).order("sort"),
    db.from("campaigns").select("*").eq("user_id", userId).eq("status", "active").order("created_at"),
    db.from("classes").select("*").eq("user_id", userId),
    db.from("vacations").select("*").eq("user_id", userId),
    life ? Promise.resolve(life) : loadLife(db, userId),
  ]);
  const s = settingsRes.data;
  return {
    wakeMin: s?.wake_min ?? 390,
    sleepMin: s?.sleep_min ?? 1350,
    kcalTarget: s?.kcal_target ?? 2300,
    planRev: s?.plan_rev ?? 1,
    workCap: readWorkCap(s?.work_cap ?? null),
    leave: (leaveRes.data ?? []).map((l) => ({ start_day: l.start_day, end_day: l.end_day, reason: l.reason, kind: l.kind ?? "leave" })),
    routines: routinesRes.data ?? [],
    campaigns: campaignsRes.data ?? [],
    classes: (classesRes.data ?? []).map((c) => ({
      id: c.id,
      course: c.course,
      title: c.title,
      room: c.room,
      weekday: c.weekday,
      startMin: c.start_min,
      endMin: c.end_min,
    })),
    life: lifeState,
  };
}

/** Each day's totals from the day_totals view, all skills together. */
export async function dayTotalsBetween(db: Db, userId: string, from: DayString, to: DayString): Promise<Map<DayString, DayTotals>> {
  const { data } = await db
    .from("day_totals")
    .select("*")
    .eq("user_id", userId)
    .gte("day", from)
    .lte("day", to)
    .limit(10000);
  const out = new Map<DayString, DayTotals>();
  for (const row of data ?? []) {
    const prev = out.get(row.day) ?? { day: row.day, minutes: 0, doneMinutes: 0, xp: 0, n: 0, nDone: 0, nRoutine: 0, nRoutineDone: 0, lastDoneAt: null, skills: {} };
    prev.minutes += row.minutes;
    prev.doneMinutes += row.done_minutes;
    prev.xp += row.xp;
    prev.n += row.n;
    prev.nDone += row.n_done;
    prev.nRoutine += row.n_routine;
    prev.nRoutineDone += row.n_routine_done;
    if (row.last_done_at && (!prev.lastDoneAt || row.last_done_at > prev.lastDoneAt)) prev.lastDoneAt = row.last_done_at;
    if (row.skill) prev.skills[row.skill] = (prev.skills[row.skill] ?? 0) + row.xp;
    out.set(row.day, prev);
  }
  return out;
}

/** The first day with a checklist; the game itself starts no earlier than GAME_START. */
export async function firstChecklistDay(db: Db, userId: string): Promise<DayString | null> {
  const { data } = await db.from("day_tasks").select("day").eq("user_id", userId).order("day").limit(1).maybeSingle();
  return data?.day ?? null;
}

/**
 * The pre-season's one list as it stands on `today`: every piece of
 * work put on the warm-up's days, once each, and whether all of it is ticked.
 * Null before it. After it, only what was ticked by its last day turns its
 * days green.
 */
export async function preseasonList(db: Db, userId: string, today: DayString): Promise<{ rows: TaskRow[]; done: boolean } | null> {
  if (today < PRESEASON_START) return null;
  const lastDay = addDays(GAME_START, -1);
  const during = inPreseason(today);
  const { data } = await db
    .from("day_tasks")
    .select("*")
    .eq("user_id", userId)
    .gte("day", PRESEASON_START)
    // During it, a week ahead too: work moved past today is not on today's list.
    .lte("day", during ? addDays(today, 7) : lastDay)
    .order("day")
    .order("sort")
    .order("start_min");
  const rows = onePerKey(
    (data ?? []).map((r) => ({ ...r, done: Boolean(r.done_at), dismissed: Boolean(r.dismissed_at) })),
    during ? today : lastDay,
  );
  return { rows, done: allDone(rows) };
}

/**
 * The Desk stop-loss for `day`: red days in a row before it (leave skipped, a
 * day with nothing ticked counted as red). Two or more: a minimum day; exactly
 * two: also tell someone.
 */
async function stopLossFor(db: Db, userId: string, day: DayString, leave: PlanContext["leave"]) {
  const firstListed = await firstChecklistDay(db, userId);
  // Only days of the game count: the pre-season and the days before it never make a red run.
  const first = firstListed && firstListed > GAME_START ? firstListed : GAME_START;
  if (!firstListed || first >= day) return { minimumDay: false, tellPartner: false };
  const totals = await dayTotalsBetween(db, userId, addDays(day, -14), addDays(day, -1));
  let red = 0;
  for (let d = addDays(day, -1); d >= first && d >= addDays(day, -14); d = addDays(d, -1)) {
    if (leaveOn(d, leave)) continue;
    if ((countRatio(totals.get(d)) ?? 0) >= BLUE_AT) break;
    red += 1;
  }
  return { minimumDay: red >= 2, tellPartner: red === 2 };
}

/**
 * How much of the reset's counted hours is done, as of the morning of `day`:
 * what was ticked since the counting started, by the Desk's tasks or his own for
 * a career goal.
 */
export async function rampStateFor(db: Db, userId: string, day: DayString): Promise<RampState> {
  if (day <= RAMP_COUNTED_FROM) return RAMP_START;
  const { data } = await db
    .from("day_tasks")
    .select("minutes")
    .eq("user_id", userId)
    .eq("skill", "desk")
    .gte("day", RAMP_COUNTED_FROM)
    .lt("day", day)
    .not("done_at", "is", null)
    .limit(1000);
  return { done: (data ?? []).reduce((n, r) => n + r.minutes, 0) };
}

/** How far back a task not done is still looked for. */
const CARRY_DAYS = 90;

/** What is owed, done, moved or dropped, as seen from one day: what laying it out needs. */
export interface CarryState {
  ledger: Ledger;
  backlog: Array<Owed<TaskRow>>;
  campaignDoneBefore: Map<string, Set<number>>;
  /** The day's rows already saved. */
  today: TaskRow[];
  /** Of those, his own: added for this day, or put here on purpose. The rest is laid out afresh. */
  own: TaskRow[];
}

export async function carryState(db: Db, userId: string, day: DayString, ctx: PlanContext): Promise<CarryState> {
  // Where every piece of work stands: the last 90 days and anything put on a later day.
  const { rows } = await allRows((lo, hi) =>
    db.from("day_tasks").select("*").eq("user_id", userId).gte("day", addDays(day, -CARRY_DAYS)).order("day").order("id").range(lo, hi),
  );
  // The sprint's blocks are owed until done, however long ago.
  const laneRows =
    day >= SPRINT_FIRST
      ? ((await db.from("day_tasks").select("day, source, ref, done_at, dismissed_at, pinned").eq("user_id", userId).eq("source", "desk").like("ref", LANE_REF_PATTERN)).data ?? [])
      : [];
  // So is a queue of the reset: a lecture watched in July is not handed out again in November.
  const queueRows =
    addDays(day, -CARRY_DAYS) > RAMP_FIRST
      ? ((await db.from("day_tasks").select("day, source, ref, done_at, dismissed_at, pinned").eq("user_id", userId).eq("source", "desk").like("ref", "R-%").lt("day", addDays(day, -CARRY_DAYS))).data ?? [])
      : [];
  const ledger = ledgerOf(
    [...rows, ...laneRows, ...queueRows].map((r) => ({ day: r.day, source: r.source, ref: r.ref, done: Boolean(r.done_at), dismissed: Boolean(r.dismissed_at), pinned: r.pinned })),
    day,
  );

  const keepOf = (r: TaskRow): Keep => {
    if (r.source === "manual" || r.source === "butler") return "done";
    if (r.source !== "desk" || parseLaneRef(r.ref)) return "drop"; // routines; campaigns and blocks follow their own order
    return deskKeep(r.ref.split("@")[0]);
  };
  const past: Array<PastTask<TaskRow>> = rows
    .filter((r) => r.day < day && !r.done_at)
    .map((r) => ({ key: taskKey(r.source, r.ref), day: r.day, from: r.carried_from, keep: keepOf(r), row: r }));
  const backlog = backlogFor(past, ledger, day);

  // Sessions each campaign finished before this day: its sessions stay put however often it is laid out.
  const campaignDoneBefore = new Map<string, Set<number>>();
  if (ctx.campaigns.length > 0) {
    const { data: doneSessions } = await db.from("day_tasks").select("day, ref").eq("user_id", userId).eq("source", "campaign").lt("day", day).not("done_at", "is", null);
    for (const r of doneSessions ?? []) {
      const [id, index] = r.ref.split(":");
      if (!campaignDoneBefore.has(id)) campaignDoneBefore.set(id, new Set());
      campaignDoneBefore.get(id)!.add(Number(index));
    }
  }

  const today = rows.filter((r) => r.day === day);
  const own = today.filter((t) => t.pinned || ((t.source === "manual" || t.source === "butler") && !t.carried_from));
  return { ledger, backlog, campaignDoneBefore, today, own };
}

/**
 * Days ahead, laid out but not saved, as if each were done in full: what they
 * would hold. For tomorrow's preview and the cost of leave.
 */
export function planAhead(ctx: PlanContext, from: DayString, to: DayString, carry: CarryState, ramp: RampState = RAMP_START): Array<{ day: DayString; plan: DayPlanOut }> {
  let state = ramp;
  const ledger: Ledger = {
    done: new Set(carry.ledger.done),
    dismissed: new Set(carry.ledger.dismissed),
    later: new Set(carry.ledger.later),
    pinnedToday: new Set(carry.ledger.pinnedToday),
    doneToday: new Set(carry.ledger.doneToday),
    since: new Map(carry.ledger.since),
  };
  const sessions = new Map([...carry.campaignDoneBefore].map(([id, done]) => [id, new Set(done)]));
  let backlog = carry.backlog;
  const out: Array<{ day: DayString; plan: DayPlanOut }> = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const plan = planTasks(d, ctx, { manual: d === from ? carry.own : [], backlog, ledger, campaignDoneBefore: sessions, dietRecent: [], minimumDay: false, tellPartner: false, ramp: state });
    // Ahead, every day's work is taken as done.
    if (d >= RAMP_COUNTED_FROM) state = { done: state.done + plan.tasks.filter((t) => t.skill === "desk").reduce((n, t) => n + t.minutes, 0) };
    out.push({ day: d, plan });
    ledger.pinnedToday.clear();
    ledger.doneToday.clear();
    for (const t of plan.tasks) {
      ledger.done.add(taskKey(t.source, t.ref));
      if (t.source === "campaign") {
        const [id, index] = t.ref.split(":");
        if (!sessions.has(id)) sessions.set(id, new Set());
        sessions.get(id)!.add(Number(index));
      }
    }
    backlog = backlog.filter((b) => !ledger.done.has(b.key));
  }
  return out;
}

/**
 * Lays the day out and saves it, unless it is already laid out from the
 * current plan. Undone tasks he added yesterday come forward first. Returns
 * whether anything was written.
 */
export async function materializeDay(db: Db, userId: string, day: DayString, opts: { force?: boolean } = {}): Promise<boolean> {
  await ensureSeeded(db, userId);

  const [{ data: settings }, { data: notes }] = await Promise.all([
    db.from("settings").select("plan_rev").eq("user_id", userId).maybeSingle(),
    db.from("day_notes").select("plan_stamp, overrides").eq("user_id", userId).eq("day", day).maybeSingle(),
  ]);
  const stamp = `${settings?.plan_rev ?? 1}:${PLAN_VERSION}`;
  if (!opts.force && notes?.plan_stamp === stamp) return false;

  const ctx = await loadPlanContext(db, userId);

  const carry = await carryState(db, userId, day, ctx);
  const { ledger, backlog, campaignDoneBefore, own } = carry;
  const existing = carry.today;
  const ownIds = new Set(own.map((t) => t.id));

  const dietRoutine = ctx.routines.find((r) => r.kind === "target" && readTarget(r.target)?.unit === "kcal");
  let dietRecent: Array<number | null> = [];
  if (dietRoutine) {
    const { data } = await db
      .from("day_tasks")
      .select("day, value")
      .eq("user_id", userId)
      .eq("source", "routine")
      .eq("ref", dietRoutine.id)
      .gte("day", addDays(day, -3))
      .lt("day", day);
    const byDay = new Map((data ?? []).map((r) => [r.day, r.value === null ? null : Number(r.value)]));
    dietRecent = [1, 2, 3].map((n) => byDay.get(addDays(day, -n)) ?? null);
  }

  // From the reset on, a slip is logged, not punished: no stop-loss (the Code: never miss twice).
  const { minimumDay, tellPartner } = day >= RAMP_FIRST ? { minimumDay: false, tellPartner: false } : await stopLossFor(db, userId, day, ctx.leave);
  const ramp = await rampStateFor(db, userId, day);
  const plan = planTasks(day, ctx, { manual: own, backlog, ledger, campaignDoneBefore, dietRecent, minimumDay, tellPartner, ramp });

  // Butler's changes to this day's tasks stay put.
  const overrides = asObject(notes?.overrides ?? null);
  for (const t of plan.tasks) {
    const o = asObject(overrides[`${t.source}:${t.ref}`] ?? null);
    if (typeof o.title === "string") t.title = o.title;
    if (typeof o.details === "string") t.details = o.details;
    if (Array.isArray(o.substeps)) t.substeps = readStrings(o.substeps);
  }

  const ownKeys = new Set(own.map((t) => taskKey(t.source, t.ref)));
  const generated = plan.tasks.filter((t) => !ownKeys.has(taskKey(t.source, t.ref)));
  if (generated.length > 0) {
    await db.from("day_tasks").upsert(
      generated.map((t) => ({
        user_id: userId,
        day,
        source: t.source,
        ref: t.ref,
        goal_id: t.goalId,
        skill: t.skill,
        title: t.title.slice(0, 200),
        details: t.details,
        substeps: t.substeps as Json,
        start_min: t.startMin,
        minutes: t.minutes,
        xp: t.xp,
        kind: t.kind,
        target: (t.target ?? null) as Json,
        effects: clean(t.effects),
        carried_from: t.carriedFrom,
        sort: plan.tasks.indexOf(t),
      })),
      { onConflict: "user_id,day,source,ref" },
    );
  }

  // His own tasks keep their content; they get a time and a place in the order.
  for (const t of plan.tasks.filter((x) => ownKeys.has(taskKey(x.source, x.ref)))) {
    const row = own.find((m) => m.source === t.source && m.ref === t.ref);
    if (row && (row.start_min !== t.startMin || row.sort !== plan.tasks.indexOf(t))) {
      await db.from("day_tasks").update({ start_min: t.startMin, sort: plan.tasks.indexOf(t) }).eq("id", row.id).eq("user_id", userId);
    }
  }

  // What the plan no longer has goes, unless it was done: a carried task that
  // no longer fits today goes back to waiting for a day with room.
  const keep = new Set(generated.map((t) => taskKey(t.source, t.ref)));
  const stale = existing.filter((t) => !ownIds.has(t.id) && !t.done_at && !keep.has(taskKey(t.source, t.ref)));
  if (stale.length > 0) {
    await db.from("day_tasks").delete().eq("user_id", userId).in("id", stale.map((t) => t.id));
  }

  await db.from("day_notes").upsert(
    { user_id: userId, day, plan_stamp: stamp, deferred: plan.deferred as Json },
    { onConflict: "user_id,day" },
  );
  return true;
}

/** Re-lay today from scratch next time it is opened (a routine, campaign or the day's shape changed). */
export async function bumpPlan(db: Db, userId: string): Promise<void> {
  const { data } = await db.from("settings").select("plan_rev").eq("user_id", userId).maybeSingle();
  await db.from("settings").update({ plan_rev: (data?.plan_rev ?? 1) + 1 }).eq("user_id", userId);
}

// ---- Ticking ------------------------------------------------------------------------------

export interface TickResult {
  error?: string;
  done?: boolean;
  crit?: boolean;
  /** XP this tick earned (0 when unticked or the number missed). */
  xp?: number;
  /** A target task whose number missed: entered but not done. */
  missed?: boolean;
}

/** Whether a number meets a task's target. */
export function meets(target: TaskTarget | null, value: number | null): boolean {
  if (value === null || Number.isNaN(value)) return false;
  if (!target) return true;
  if (target.max !== undefined && value > target.max) return false;
  if (target.min !== undefined && value < target.min) return false;
  return true;
}

/**
 * Ticks a task (or unticks it). What the tick did — time and units toward its
 * goal, the Desk counters — is recorded as progress events, and taken back on
 * an untick. A number task is done only if its number meets the target.
 */
export async function tickTask(
  db: Db,
  userId: string,
  taskId: string,
  input: { done: boolean; value?: number | null },
): Promise<TickResult> {
  const { data: task } = await db.from("day_tasks").select("*").eq("user_id", userId).eq("id", taskId).maybeSingle();
  if (!task) return { error: "That task is not on the list any more." };

  const target = readTarget(task.target);
  const value = input.value !== undefined ? input.value : task.value === null ? null : Number(task.value);
  let done = input.done;
  let missed = false;
  if (done && task.kind !== "task") {
    if (value === null) return { error: `Enter ${(target?.label ?? "the number").toLowerCase()} first.` };
    if (!meets(target, value)) {
      done = false;
      missed = true;
    }
  }

  const crit = done ? isCrit(task.id) : false;
  const doneAt = done ? (task.done_at ?? nowIso()) : null;
  const { error } = await db
    .from("day_tasks")
    .update({ done_at: doneAt, value, crit })
    .eq("user_id", userId)
    .eq("id", taskId);
  if (error) return { error: "Could not save that tick." };

  await db.from("progress_events").delete().eq("user_id", userId).eq("task_id", taskId);
  if (done) {
    const effects = readEffects(task.effects);
    const keys = [...new Set(effects.map((e) => e.goalKey).filter((k): k is string => Boolean(k)))];
    const ids = new Map<string, string>();
    if (keys.length > 0) {
      const { data } = await db.from("life_goals").select("id, key").eq("user_id", userId).in("key", keys);
      for (const row of data ?? []) if (row.key) ids.set(row.key, row.id);
    }
    const rows = effects.flatMap((e): TablesInsert<"progress_events">[] => {
      if (e.counter) {
        const amount = e.fromValue ? (value ?? 0) : (e.amount ?? 1);
        return [{ user_id: userId, task_id: taskId, day: task.day, counter: e.counter, units: amount, value: e.fromValue ? value : null }];
      }
      const goalId = e.goalId ?? (e.goalKey ? ids.get(e.goalKey) : undefined);
      if (!goalId) return [];
      return [
        {
          user_id: userId,
          task_id: taskId,
          goal_id: goalId,
          day: task.day,
          minutes: e.minutes ?? 0,
          units: e.units ?? 0,
          value: e.value ?? (e.fromValue ? value : null),
        },
      ];
    });
    if (rows.length > 0) await db.from("progress_events").insert(rows, { defaultToNull: false });
  }

  if (task.source === "campaign") {
    const [campaignId] = task.ref.split(":");
    const { data: c } = await db.from("campaigns").select("id, sessions, status").eq("user_id", userId).eq("id", campaignId).maybeSingle();
    if (c) {
      // Sessions can be done out of order when the timeline doubles up: the next is the first not done.
      const total = readSessions(c.sessions).length;
      const { data: doneRows } = await db.from("day_tasks").select("ref").eq("user_id", userId).eq("source", "campaign").like("ref", `${campaignId}:%`).not("done_at", "is", null);
      const doneIdx = new Set((doneRows ?? []).map((r) => Number(r.ref.split(":")[1])));
      let next = 0;
      while (doneIdx.has(next)) next += 1;
      await db
        .from("campaigns")
        .update({ next_index: next, status: next >= total ? "done" : c.status === "stopped" ? "stopped" : "active" })
        .eq("user_id", userId)
        .eq("id", c.id);
    }
  }

  return { done, crit, missed, xp: done ? (crit ? task.xp * 2 : task.xp) : 0 };
}

/** One task he adds himself (or Butler adds for him), optionally already done. */
export async function addOwnTask(
  db: Db,
  userId: string,
  day: DayString,
  input: {
    title: string;
    details?: string | null;
    substeps?: string[];
    goalId?: string | null;
    minutes: number;
    startMin?: number | null;
    effects?: Effect[];
    done?: boolean;
    source?: "manual" | "butler";
  },
  life?: LifeState,
): Promise<{ id?: string; error?: string; xp?: number }> {
  const state = life ?? (await loadLife(db, userId));
  const goalId = input.goalId && state.tree.byId.has(input.goalId) ? input.goalId : null;
  const minutes = Math.max(0, Math.min(600, Math.round(input.minutes)));
  const effects: Effect[] = input.effects && input.effects.length > 0 ? input.effects : goalId ? [{ goalId, minutes }] : [];
  const { data, error } = await db
    .from("day_tasks")
    .insert({
      user_id: userId,
      day,
      source: input.source ?? "manual",
      ref: randomUUID(),
      goal_id: goalId,
      skill: skillOf(state.tree, goalId),
      title: input.title.slice(0, 200),
      details: input.details ?? null,
      substeps: (input.substeps ?? []) as Json,
      start_min: input.startMin ?? null,
      minutes,
      xp: taskXp(minutes),
      kind: "task",
      effects: clean(effects),
      sort: 999,
    })
    .select("id, xp")
    .single();
  if (error || !data) return { error: "Could not add it." };
  if (input.done) {
    const tick = await tickTask(db, userId, data.id, { done: true });
    return { id: data.id, xp: tick.xp };
  }
  return { id: data.id, xp: 0 };
}
