import { formatClock, type DayString } from "@/lib/engine/dates";
import { GAME_START_LABEL } from "@/lib/constants";
import { BLUE_AT, tickedShare, ticksToBlue } from "@/lib/engine/game";

/**
 * What the 15-minute tick says: the morning's list, the evening's
 * "what is left" and a late warning on a red day. Pure: the tick reads, these
 * decide, the tick sends. Each fires once, by its kind and dedupe key.
 */

export type NudgeKind = "morning" | "evening" | "late";

export interface Nudge {
  kind: NudgeKind;
  dedupeKey: string;
  title: string;
  body: string;
  url: string;
}

export interface NudgeTask {
  title: string;
  minutes: number;
  startMin: number | null;
  done: boolean;
  /** "target" tasks (the calorie line) are entered at night, not done in a slot. */
  kind: string;
  /** A routine counts half toward the day's colour. */
  source: string;
}

export interface NudgeInput {
  now: Date;
  day: DayString;
  nowMin: number;
  dayIndex: number;
  settings: { quietStartMin: number; quietEndMin: number; morningMin: number; sleepMin: number };
  tasks: NudgeTask[];
  onLeave: boolean;
  quote: string | null;
  streak: number;
  /** The warm-up: the short list before the game starts, no routine, never red. */
  preseason: boolean;
  /** `kind:dedupeKey` of everything sent before. */
  alreadySent: Set<string>;
}

/** The evening's "what is left" comes this long before lights out. */
export const EVENING_BEFORE_MIN = 120;
/** The late warning on a red day, this long before lights out. */
export const LATE_BEFORE_MIN = 45;
/** A nudge this long after its time is no longer worth sending. */
const WINDOW_MIN = 90;

export function nudgeKey(kind: NudgeKind, dedupeKey: string): string {
  return `${kind}:${dedupeKey}`;
}

/** Quiet hours usually wrap midnight (23:30 to 08:00). */
export function inQuietHours(nowMin: number, start: number, end: number): boolean {
  if (start === end) return false;
  return start < end ? nowMin >= start && nowMin < end : nowMin >= start || nowMin < end;
}

/** Inside [at, at + window), across midnight if need be. */
function within(nowMin: number, at: number, window = WINDOW_MIN): boolean {
  return (nowMin - at + 1440) % 1440 < window;
}

/** How much of a list is done, by time. */
export function listCompletion(tasks: NudgeTask[]): number {
  const total = tasks.reduce((s, t) => s + Math.max(1, t.minutes), 0);
  if (total === 0) return 0;
  return tasks.filter((t) => t.done).reduce((s, t) => s + Math.max(1, t.minutes), 0) / total;
}

const names = (tasks: NudgeTask[], n = 4) =>
  tasks.length <= n ? tasks.map((t) => t.title).join(", ") : `${tasks.slice(0, n).map((t) => t.title).join(", ")} and ${tasks.length - n} more`;

export function computeNudges(input: NudgeInput): Nudge[] {
  const { day, nowMin, settings, tasks, onLeave, alreadySent } = input;
  const out: Nudge[] = [];
  const quiet = inQuietHours(nowMin, settings.quietStartMin, settings.quietEndMin);
  const add = (n: Nudge) => {
    if (!alreadySent.has(nudgeKey(n.kind, n.dedupeKey))) out.push(n);
  };

  if (quiet || onLeave || tasks.length === 0) return out;

  const left = tasks.filter((t) => !t.done);
  const doable = left.filter((t) => t.kind !== "target");
  const share = tickedShare(tasks);

  if (within(nowMin, settings.morningMin)) {
    if (input.preseason) {
      if (left.length > 0) {
        add({
          kind: "morning",
          dedupeKey: day,
          title: `Day ${input.dayIndex} of 1826`,
          body: `${input.quote ? `${input.quote} ` : ""}${left.length} ${left.length === 1 ? "thing" : "things"} left before ${GAME_START_LABEL}: ${names(left, 3)}.`,
          url: "/today",
        });
      }
    } else {
      const first = [...tasks].filter((t) => t.startMin !== null && !t.done).sort((a, b) => (a.startMin ?? 0) - (b.startMin ?? 0))[0];
      add({
        kind: "morning",
        dedupeKey: day,
        title: `Day ${input.dayIndex} of 1826`,
        body: `${input.quote ? `${input.quote} ` : ""}${tasks.length} things today${first ? `; first, ${first.title} at ${formatClock(first.startMin ?? 0)}` : ""}.`,
        url: "/today",
      });
    }
  }

  // The pre-season has no evening: its list spans three days and its days are never red.
  if (input.preseason) return out;

  const evening = (settings.sleepMin - EVENING_BEFORE_MIN + 1440) % 1440;
  if (within(nowMin, evening) && left.length > 0) {
    add({
      kind: "evening",
      dedupeKey: day,
      title: share < BLUE_AT ? `Red so far: ${left.length} left` : `${left.length} left before lights out`,
      body: `${names(left)}. Lights out at ${formatClock(settings.sleepMin)}.`,
      url: "/today",
    });
  }

  const late = (settings.sleepMin - LATE_BEFORE_MIN + 1440) % 1440;
  if (within(nowMin, late, LATE_BEFORE_MIN) && share < BLUE_AT && doable.length > 0) {
    const need = ticksToBlue(tasks);
    // The heaviest first: a task counts double a routine toward blue.
    const start = doable.find((t) => t.source !== "routine") ?? doable[0];
    add({
      kind: "late",
      dedupeKey: day,
      title: "Today is red",
      body: `${need} more ${need === 1 ? "tick makes" : "ticks make"} today blue${input.streak > 0 ? ` and keep the ${input.streak}-day streak` : ""}. Start with ${start.title}.`,
      url: "/today",
    });
  }

  return out;
}
