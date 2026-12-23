import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

import { LOCALE } from "@/config/owner";
import { now } from "@/lib/clock";
import { LAST_DATE, START_DATE, TIMEZONE, TOTAL_DAYS } from "@/lib/constants";

/**
 * Date maths in the owner's time zone. Every "day" in 1826 is a calendar day
 * in TIMEZONE, and every boundary is midnight there. Nothing here reads the
 * clock unless you let it default to `now()`, so all of it is testable.
 */

/** A calendar day in the owner's time zone, formatted `YYYY-MM-DD`. */
export type DayString = string;

const MS_PER_DAY = 86_400_000;
const MS_PER_MINUTE = 60_000;

export const START_MS = localMidnight(START_DATE).getTime();
export const DEADLINE_MS = localMidnight(LAST_DATE).getTime();

/** Days since the Unix epoch for a `YYYY-MM-DD` string, timezone-free. */
function epochDay(day: DayString): number {
  const [y, m, d] = day.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / MS_PER_DAY);
}

/** `YYYY-MM-DD` for a UTC-days number. */
function fromEpochDay(n: number): DayString {
  const d = new Date(n * MS_PER_DAY);
  return [
    String(d.getUTCFullYear()).padStart(4, "0"),
    String(d.getUTCMonth() + 1).padStart(2, "0"),
    String(d.getUTCDate()).padStart(2, "0"),
  ].join("-");
}

/** The calendar day an instant falls on. */
export function localDay(at: Date = now()): DayString {
  return formatInTimeZone(at, TIMEZONE, "yyyy-MM-dd");
}

/** Today, in the owner's time zone. */
export function todayLocal(at: Date = now()): DayString {
  return localDay(at);
}

/** The instant of local midnight that opens the given day. */
export function localMidnight(day: DayString): Date {
  return fromZonedTime(`${day}T00:00:00`, TIMEZONE);
}

/** True when `day` lies inside the app's window, START_DATE..LAST_DATE inclusive. */
export function inWindow(day: DayString): boolean {
  return day >= START_DATE && day <= LAST_DATE;
}

/** `day` pulled inside START_DATE..LAST_DATE. */
export function clampToWindow(day: DayString): DayString {
  return day < START_DATE ? START_DATE : day > LAST_DATE ? LAST_DATE : day;
}

/** Shift a day string by whole days. */
export function addDays(day: DayString, delta: number): DayString {
  return fromEpochDay(epochDay(day) + delta);
}

/** Whole calendar days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: DayString, to: DayString): number {
  return epochDay(to) - epochDay(from);
}

/**
 * The 1826 day number. Day 1 is START_DATE . Days before the start are zero
 * or negative; TOTAL_DAYS + 1 is the deadline itself.
 */
export function dayIndex(at: Date | DayString = now()): number {
  const day = typeof at === "string" ? at : localDay(at);
  return daysBetween(START_DATE, day) + 1;
}

/** Days remaining, including today. Clamped to 0..TOTAL_DAYS. */
export function daysLeft(at: Date | DayString = now()): number {
  const remaining = TOTAL_DAYS - dayIndex(at) + 1;
  return Math.min(TOTAL_DAYS, Math.max(0, remaining));
}

/** Minutes since local midnight, 0..1439. */
export function minutesOfDay(at: Date = now()): number {
  const [h, m] = formatInTimeZone(at, TIMEZONE, "HH:mm").split(":").map(Number);
  return h * 60 + m;
}

/** Milliseconds elapsed since local midnight. */
export function msSinceMidnight(at: Date = now()): number {
  return at.getTime() - localMidnight(localDay(at)).getTime();
}

/** Milliseconds until the next local midnight. */
export function msLeftToday(at: Date = now()): number {
  return localMidnight(addDays(localDay(at), 1)).getTime() - at.getTime();
}

/** How far today has drained, 0 at local midnight to 1 at the next one. */
export function dayFraction(at: Date = now()): number {
  return clamp01(msSinceMidnight(at) / MS_PER_DAY);
}

/** Fraction of the whole 1826 window that has elapsed, clamped to 0..1. */
export function elapsedFraction(at: Date = now()): number {
  return clamp01((at.getTime() - START_MS) / (DEADLINE_MS - START_MS));
}

/** The elapsed percentage, as a string with exactly `decimals` places. */
export function elapsedPercent(at: Date = now(), decimals = 5): string {
  return (elapsedFraction(at) * 100).toFixed(decimals);
}

function clamp01(n: number): number {
  if (Number.isNaN(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

/** `HH:MM:SS` from a millisecond duration. Negative durations clamp to zero. */
export function formatHMS(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
}

/** `5h 20m` from a minute count. Sub-hour durations drop the hours. */
export function formatHM(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `${m}m`;
  return `${h}h ${String(m).padStart(2, "0")}m`;
}

/** `HH:MM` from minutes since midnight. 1440 renders as `24:00`. */
export function formatClock(minutes: number): string {
  const clamped = Math.max(0, Math.min(1440, Math.round(minutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * `HH:MM` back to minutes since midnight, or null if it is not a time.
 *
 * A `<input type="time">` cannot hold "24:00", so a zero read as an *end* is
 * the end of the day rather than its start; callers pass `endOfDay` for that.
 */
export function parseClock(value: string, endOfDay = false): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;

  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 24 || minutes > 59) return null;

  const total = hours * 60 + minutes;
  if (total > 1440) return null;
  if (total === 0 && endOfDay) return 1440;
  return total;
}

/** `Mon 6 Jan 2025` — how a day is written everywhere in the UI. */
export function formatDayLabel(day: DayString): string {
  return formatInTimeZone(localMidnight(day), TIMEZONE, "EEE d MMM yyyy");
}

/** `Jan 2025` for a month key. */
export function formatMonthLabel(monthDay: DayString): string {
  return formatInTimeZone(localMidnight(monthDay), TIMEZONE, "MMM yyyy");
}

/** First day of the month containing `day`. */
export function monthStart(day: DayString): DayString {
  return `${day.slice(0, 7)}-01`;
}

/** Every day of the 1826 window, in order. Day 1 first. */
export function allDays(): DayString[] {
  const out: DayString[] = new Array(TOTAL_DAYS);
  for (let i = 0; i < TOTAL_DAYS; i++) out[i] = addDays(START_DATE, i);
  return out;
}

/** Minutes as a clock range: `09:30–11:00`. A range ending at midnight ends at `23:59`. */
export function formatRange(startMin: number, endMin: number): string {
  return `${formatClock(startMin)}–${formatClock(endMin >= 1440 ? 1439 : endMin)}`;
}

export { MS_PER_DAY, MS_PER_MINUTE };

/** A moment as the owner reads it: their locale, their time zone, a 24-hour clock. */
export function formatLocal(at: Date, options: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }): string {
  return at.toLocaleString(LOCALE, { timeZone: TIMEZONE, hour12: false, ...options });
}

/** "2025-07-24T17:30" read as the owner's local time; a string with its own offset as given. Null if it is not a time. */
export function parseLocal(value: string): Date | null {
  const v = value.trim();
  const at = /([zZ]|[+-]\d{2}:?\d{2})$/.test(v) ? new Date(v) : fromZonedTime(v.length === 16 ? `${v}:00` : v, TIMEZONE);
  return Number.isNaN(at.getTime()) ? null : at;
}

/** Midnight at the start of this month, locally. */
export function localMonthStart(at: Date): Date {
  return localMidnight(`${localDay(at).slice(0, 7)}-01`);
}

/** A calendar day in words, however the caller wants it: "5 Jul" unless told otherwise. */
export function formatDay(day: DayString, options: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" }): string {
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(LOCALE, { ...options, timeZone: "UTC" });
}
