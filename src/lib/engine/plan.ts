import type { DaySlot } from "@/lib/db/types";

/**
 * Laying out one day's checklist: what has a set time keeps it, and
 * everything else is fitted into the gaps between waking and sleep, around
 * meals and classes, in the part of the day it belongs to. What does not fit
 * is left off rather than squeezed in: the list must be possible to finish
 * with a proper night's sleep.
 */

export interface Span {
  startMin: number;
  endMin: number;
}

export interface Busy extends Span {
  label: string;
  /** A meal: a short task that allows it (a phone call) may share it. */
  soft?: boolean;
}

export interface FixedItem<T> {
  item: T;
  startMin: number;
  minutes: number;
  /** Its name, so another item can follow it (a routine's key: "workout_home_2"). */
  key?: string;
}

export interface FlexibleItem<T> {
  item: T;
  minutes: number;
  /** It may shrink to this much rather than be left off (a campaign session). */
  minMinutes?: number;
  slot: DaySlot;
  /** Higher goes first. */
  priority: number;
  /** May share a meal when nothing else fits in its slot (a call during lunch). */
  allowSoft?: boolean;
  /** Its name, so another item can follow it. */
  key?: string;
  /**
   * Placed straight after the item named this (or named this and an
   * underscore: "workout" follows "workout_home_2"), when that item is on the
   * day: the bath after the workout. Without it, its own slot as usual.
   */
  after?: string;
}

/** Whether `key` is the item `after` names: the same, or one of its family ("workout_2" for "workout"). */
export function follows(key: string | undefined, after: string): boolean {
  return key !== undefined && (key === after || key.startsWith(`${after}_`));
}

export interface Placed<T> {
  item: T;
  startMin: number;
  minutes: number;
}

export interface DayPlan<T> {
  placed: Placed<T>[];
  /** What did not fit today. */
  deferred: T[];
}

/** Starts are rounded up to this many minutes, so times read like a person wrote them. */
export const STEP_MIN = 5;

const roundUp = (n: number) => Math.ceil(n / STEP_MIN) * STEP_MIN;

/** The part of the day each slot means, clipped to waking hours. */
export function slotWindow(slot: DaySlot, wakeMin: number, sleepMin: number): Span {
  const clip = (s: number, e: number): Span => ({ startMin: Math.max(wakeMin, s), endMin: Math.min(sleepMin, e) });
  switch (slot) {
    case "wake":
      return clip(wakeMin, wakeMin + 90);
    case "morning":
      return clip(wakeMin, 720);
    case "midday":
      return clip(660, 900);
    case "afternoon":
      return clip(780, 1080);
    case "evening":
      return clip(1020, sleepMin);
    case "night":
      return clip(sleepMin - 90, sleepMin);
    case "any":
      return clip(wakeMin, sleepMin);
  }
}

/** Spans sorted and joined where they touch. */
export function merge(spans: Span[]): Span[] {
  const sorted = spans
    .filter((s) => s.endMin > s.startMin)
    .map((s) => ({ startMin: s.startMin, endMin: s.endMin }))
    .sort((a, b) => a.startMin - b.startMin);
  const out: Span[] = [];
  for (const s of sorted) {
    const last = out[out.length - 1];
    if (last && s.startMin <= last.endMin) last.endMin = Math.max(last.endMin, s.endMin);
    else out.push(s);
  }
  return out;
}

/** The free stretches inside `window` that nothing in `taken` covers. */
export function gaps(window: Span, taken: Span[]): Span[] {
  const out: Span[] = [];
  let cursor = window.startMin;
  for (const t of merge(taken)) {
    if (t.endMin <= cursor) continue;
    if (t.startMin >= window.endMin) break;
    if (t.startMin > cursor) out.push({ startMin: cursor, endMin: Math.min(t.startMin, window.endMin) });
    cursor = Math.max(cursor, t.endMin);
  }
  if (cursor < window.endMin) out.push({ startMin: cursor, endMin: window.endMin });
  return out.filter((g) => g.endMin > g.startMin);
}

/**
 * Where `minutes` fits in `window`: the earliest gap that holds it, or for the
 * night the latest (tidying up goes just before lights out). With `minMinutes`,
 * a shorter stretch will do when nothing holds the full length.
 */
function findSpot(
  window: Span,
  taken: Span[],
  minutes: number,
  minMinutes: number,
  latest: boolean,
): { startMin: number; minutes: number } | null {
  const free = gaps(window, taken)
    .map((g) => ({ startMin: roundUp(g.startMin), endMin: g.endMin }))
    .filter((g) => g.endMin > g.startMin);
  const ordered = latest ? [...free].reverse() : free;

  for (const g of ordered) {
    if (g.endMin - g.startMin >= minutes) {
      const start = latest ? Math.floor((g.endMin - minutes) / STEP_MIN) * STEP_MIN : g.startMin;
      return { startMin: Math.max(start, g.startMin), minutes };
    }
  }
  if (minMinutes < minutes) {
    const best = [...free].sort((a, b) => b.endMin - b.startMin - (a.endMin - a.startMin))[0];
    if (best && best.endMin - best.startMin >= minMinutes) {
      return { startMin: best.startMin, minutes: best.endMin - best.startMin };
    }
  }
  return null;
}

/** Waking up and going to bed: the edges of the day, claimed before anything else. */
const anchored = (slot: DaySlot) => slot === "wake" || slot === "night";

/**
 * The day laid out. Items with a set time keep it; the rest go into the
 * earliest gap of their slot (the latest, for the night), then anywhere in the
 * waking day, shrinking if they may. What belongs to waking up and going to
 * bed is placed first, so a crowded day cannot push it to the wrong end; then
 * the rest, highest priority first. An item that follows another waits for it
 * and takes the first gap after it ends, before anything of lower priority can
 * claim that gap. A moment that takes no time (lights out) always fits at its
 * edge. Whatever still does not fit is deferred.
 */
export function planDay<T>(input: {
  wakeMin: number;
  sleepMin: number;
  busy: Busy[];
  fixed: FixedItem<T>[];
  flexible: FlexibleItem<T>[];
}): DayPlan<T> {
  const { wakeMin, sleepMin } = input;
  const taken: Span[] = [
    ...input.busy,
    ...input.fixed.map((f) => ({ startMin: f.startMin, endMin: f.startMin + f.minutes })),
  ];
  const placed: Placed<T>[] = input.fixed.map((f) => ({ item: f.item, startMin: f.startMin, minutes: f.minutes }));
  const deferred: T[] = [];

  // Stable: equal priorities keep the order they were given in.
  const queue = input.flexible
    .map((f, i) => ({ f, i }))
    .sort((a, b) => Number(anchored(b.f.slot)) - Number(anchored(a.f.slot)) || b.f.priority - a.f.priority || a.i - b.i);

  const softSpans = input.busy.filter((b) => b.soft);
  const isSoft = (t: Span) => softSpans.some((b) => b.startMin === t.startMin && b.endMin === t.endMin);

  // Where each named item ended up: its end, or null when it was left off.
  const ends = new Map<string, number | null>();
  for (const f of input.fixed) if (f.key) ends.set(f.key, f.startMin + f.minutes);
  const keys = [...input.fixed.map((f) => f.key), ...input.flexible.map((f) => f.key)];
  /** The end of the item `after` names, if it is on the day and placed; null when it is not coming. */
  const anchorEnd = (after: string): number | null | undefined => {
    for (const [key, end] of ends) if (follows(key, after) && end !== null) return end;
    // Still to be placed: wait for it.
    if (keys.some((k) => follows(k, after) && !ends.has(k as string))) return undefined;
    return null;
  };
  const waiting: Array<FlexibleItem<T>> = [];

  const place = (f: FlexibleItem<T>, from: number | null) => {
    const minMinutes = Math.min(f.minMinutes ?? f.minutes, f.minutes);
    const own = slotWindow(f.slot, wakeMin, sleepMin);
    if (f.minutes <= 0) {
      const first = gaps(own, taken)[0]?.startMin ?? own.startMin;
      const at = f.slot === "night" ? own.endMin : Math.min(roundUp(first), own.endMin);
      placed.push({ item: f.item, startMin: at, minutes: 0 });
      if (f.key) ends.set(f.key, at);
      return;
    }
    const spot =
      (from !== null ? findSpot({ startMin: from, endMin: sleepMin }, taken, f.minutes, minMinutes, false) : null) ??
      findSpot(own, taken, f.minutes, minMinutes, f.slot === "night") ??
      (f.allowSoft ? findSpot(own, taken.filter((t) => !isSoft(t)), f.minutes, minMinutes, false) : null) ??
      (f.slot === "any" ? null : findSpot(slotWindow("any", wakeMin, sleepMin), taken, f.minutes, minMinutes, false));
    if (!spot) {
      deferred.push(f.item);
      if (f.key) ends.set(f.key, null);
    } else {
      taken.push({ startMin: spot.startMin, endMin: spot.startMin + spot.minutes });
      placed.push({ item: f.item, startMin: spot.startMin, minutes: spot.minutes });
      if (f.key) ends.set(f.key, spot.startMin + spot.minutes);
    }
    // Whatever was waiting for this one goes now, straight after it.
    for (const w of [...waiting]) {
      const at = waiting.indexOf(w);
      // Placed already, by a call further down.
      if (at === -1) continue;
      const end = anchorEnd(w.after as string);
      if (end === undefined) continue;
      waiting.splice(at, 1);
      place(w, end);
    }
  };

  for (const { f } of queue) {
    if (f.after) {
      const end = anchorEnd(f.after);
      if (end === undefined) {
        waiting.push(f);
        continue;
      }
      place(f, end);
    } else place(f, null);
  }
  // Anything still waiting (its item never came): its own slot.
  for (const w of waiting.splice(0)) place(w, null);

  placed.sort((a, b) => a.startMin - b.startMin);
  return { placed, deferred };
}

/** Minutes between waking and sleep that nothing busy takes up. */
export function freeMinutes(wakeMin: number, sleepMin: number, busy: Span[]): number {
  return gaps({ startMin: wakeMin, endMin: sleepMin }, busy).reduce((sum, g) => sum + g.endMin - g.startMin, 0);
}
