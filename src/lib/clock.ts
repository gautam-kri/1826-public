import { formatInTimeZone } from "date-fns-tz";

import { DEMO_DAY } from "@/config/owner";
import { TIMEZONE } from "@/lib/constants";
import { DEMO } from "@/lib/demo/flag";

/**
 * The app's clock. Outside the demo it is the real one. In the demo the time
 * of day is real but the date is always DEMO_DAY, so the made-up plan is
 * mid-flight whenever someone runs it. The server, the browser and the demo
 * database (lib/demo/database.ts) all shift by the same whole number of days.
 */

const MS_PER_DAY = 86_400_000;

/** `real`, moved by whole days onto `demoDay`. */
export function onDemoDay(real: Date, demoDay: string, timeZone: string): Date {
  const today = Date.parse(`${formatInTimeZone(real, timeZone, "yyyy-MM-dd")}T00:00:00Z`);
  const shift = Date.parse(`${demoDay}T00:00:00Z`) - today;
  return new Date(real.getTime() + Math.round(shift / MS_PER_DAY) * MS_PER_DAY);
}

export function now(): Date {
  const real = new Date();
  return DEMO ? onDemoDay(real, DEMO_DAY, TIMEZONE) : real;
}

export const nowMs = (): number => now().getTime();
export const nowIso = (): string => now().toISOString();
