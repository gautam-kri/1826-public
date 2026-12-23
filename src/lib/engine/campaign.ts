import { LAST_DATE } from "@/lib/constants";
import { isoWeekday } from "@/lib/engine/classes";
import { addDays, type DayString } from "@/lib/engine/dates";

/**
 * Putting a goal on the timeline: the days a campaign runs, and whether
 * what is left of the goal fits in them. Pure, so the sheet can show the fit
 * before anything is asked of the model.
 */

/** Most sessions planned in one go: a month of them. Longer goals are planned a round at a time. */
export const CAMPAIGN_MAX_SESSIONS = 31;
/** A day's session is never planned longer than this: it has to fit a day with proper sleep. */
export const CAMPAIGN_MAX_MINUTES = 180;
export const CAMPAIGN_MIN_MINUTES = 10;

/** The days a campaign runs: start to end (or on, when there is no end) on the given weekdays, at most `max`. */
export function campaignDays(
  start: DayString,
  end: DayString | null,
  weekdays: number[],
  max: number = CAMPAIGN_MAX_SESSIONS,
  last: DayString = LAST_DATE,
): DayString[] {
  const out: DayString[] = [];
  if (weekdays.length === 0 || max <= 0) return out;
  const stop = end && end < last ? end : last;
  for (let d = start; d <= stop && out.length < max; d = addDays(d, 1)) {
    if (weekdays.includes(isoWeekday(d))) out.push(d);
  }
  return out;
}

export interface CampaignFit {
  /** Sessions it takes at the chosen minutes; null when nothing says how much is left. */
  neededSessions: number | null;
  /** The work left fits the sessions at the chosen minutes (or nothing says otherwise). */
  fits: boolean;
  /** Minutes a session would need to finish it in these sessions, rounded up to 5; null if unknown or over the cap. */
  finishMinutes: number | null;
  /** Share of what is left these sessions cover at the chosen minutes, 0 to 1 (1 when unknown). */
  coverage: number;
}

export function fitCampaign(remainingMin: number | null, sessions: number, minutes: number): CampaignFit {
  if (remainingMin === null) return { neededSessions: null, fits: true, finishMinutes: null, coverage: 1 };
  if (remainingMin <= 0) return { neededSessions: 0, fits: true, finishMinutes: null, coverage: 1 };
  const neededSessions = Math.ceil(remainingMin / Math.max(1, minutes));
  if (sessions <= 0) return { neededSessions, fits: false, finishMinutes: null, coverage: 0 };
  const raw = Math.max(CAMPAIGN_MIN_MINUTES, Math.ceil(remainingMin / sessions / 5) * 5);
  return {
    neededSessions,
    fits: neededSessions <= sessions,
    finishMinutes: raw <= CAMPAIGN_MAX_MINUTES ? raw : null,
    coverage: Math.min(1, (sessions * minutes) / remainingMin),
  };
}
