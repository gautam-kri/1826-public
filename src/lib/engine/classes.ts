import { localDay, localMidnight, minutesOfDay, type DayString } from "@/lib/engine/dates";

/**
 * The class timetable and attendance: which class is about to start,
 * which has just ended, and how many more can be missed.
 */

export interface ClassSlot {
  id: string;
  course: string;
  title: string | null;
  room: string | null;
  /** ISO weekday: Monday 1 to Sunday 7. */
  weekday: number;
  startMin: number;
  endMin: number;
}

/** ISO weekday of a calendar day. */
export function isoWeekday(day: DayString): number {
  const sunday0 = new Date(localMidnight(day).getTime() + 5.5 * 3_600_000).getUTCDay();
  return sunday0 === 0 ? 7 : sunday0;
}

export function classesOn(slots: ClassSlot[], day: DayString): ClassSlot[] {
  const weekday = isoWeekday(day);
  return slots.filter((s) => s.weekday === weekday).sort((a, b) => a.startMin - b.startMin);
}

/** Classes starting within the next `leadMin` minutes (not yet started). */
export function startingSoon(slots: ClassSlot[], now: Date, leadMin = 10): ClassSlot[] {
  const nowMin = minutesOfDay(now);
  return classesOn(slots, localDay(now)).filter((s) => s.startMin > nowMin && s.startMin - nowMin <= leadMin);
}

/** Classes that ended in the last `windowMin` minutes: time to ask whether he went. */
export function justEnded(slots: ClassSlot[], now: Date, windowMin = 20): ClassSlot[] {
  const nowMin = minutesOfDay(now);
  return classesOn(slots, localDay(now)).filter((s) => nowMin >= s.endMin && nowMin - s.endMin < windowMin);
}

export interface AttendanceSummary {
  course: string;
  attended: number;
  held: number;
  /** 0..100, or null before any class is recorded. */
  percent: number | null;
  /** Classes that can be missed in a row from now and stay at or above the line. */
  canMiss: number;
  /** Classes that must be attended in a row to get back to the line; 0 when above it. */
  mustAttend: number;
}

/**
 * How many classes can still be missed. With `a` attended of `h` held and a line of `p`:
 * missing `k` more keeps a / (h + k) >= p while k <= a/p − h; getting back
 * above it takes `n` attended in a row where (a + n) / (h + n) >= p, so
 * n >= (p·h − a) / (1 − p).
 */
export function attendanceSummary(course: string, attended: number, held: number, minPct: number): AttendanceSummary {
  const p = Math.min(1, Math.max(0, minPct / 100));
  const percent = held > 0 ? (attended / held) * 100 : null;

  let canMiss = 0;
  if (p === 0) canMiss = Number.POSITIVE_INFINITY;
  else canMiss = Math.max(0, Math.floor(attended / p - held + 1e-9));

  let mustAttend = 0;
  if (held > 0 && attended / held < p) {
    mustAttend = p >= 1 ? Number.POSITIVE_INFINITY : Math.ceil((p * held - attended) / (1 - p) - 1e-9);
  }

  return { course, attended, held, percent, canMiss, mustAttend };
}

/** "MA 203 at 09:00 in 7/101" */
export function describeSlot(slot: Pick<ClassSlot, "course" | "title" | "room">): string {
  const name = slot.title ? `${slot.course} (${slot.title})` : slot.course;
  return slot.room ? `${name} in ${slot.room}` : name;
}
