import { PHASES, WINDOW } from "@/config/owner";

/**
 * The window the whole app hangs off, worked out from config/owner.ts.
 */

const DAY_MS = 86_400_000;
const at = (day: string) => Date.parse(`${day}T00:00:00Z`);
const written = (day: string) => new Date(at(day)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** Day 1. */
export const START_DATE: string = WINDOW.start;

/** How many days there are. */
export const TOTAL_DAYS: number = WINDOW.days;

/**
 * The day after the last one: the deadline, at local midnight. It is also the
 * last day any date control offers. Nothing in the app (pickers, navigators,
 * what an action will save) reaches outside START_DATE..LAST_DATE.
 */
export const LAST_DATE: string = new Date(at(START_DATE) + TOTAL_DAYS * DAY_MS).toISOString().slice(0, 10);

/** "6 Jan 2030": the deadline, as the UI writes it. */
export const LAST_DATE_LABEL = written(LAST_DATE);

/** What an action says when asked for a day outside the window. */
export const WINDOW_ERROR = `1826 runs from ${written(START_DATE)} to ${LAST_DATE_LABEL}.`;

/** Every "day" boundary in this app is midnight here. */
export const TIMEZONE: string = WINDOW.timeZone;

/** "1 July": the game's first day, and the warm-up before it, as the UI writes them. */
const dayAndMonth = (day: string) => new Date(at(day)).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
export const GAME_START_LABEL = dayAndMonth(PHASES.gameStart);
export const WARM_UP_LABEL = `${dayAndMonth(PHASES.warmUpFirst)} to ${dayAndMonth(new Date(at(PHASES.gameStart) - DAY_MS).toISOString().slice(0, 10))}`;

/** How many days each year of the plan has, from one anniversary of day 1 to the next: a ring each on the sigil. */
export const YEAR_LENGTHS: number[] = (() => {
  const [y, m, d] = START_DATE.split("-").map(Number);
  const lengths: number[] = [];
  for (let left = TOTAL_DAYS, n = 0; left > 0; n++) {
    const year = Math.min(left, Math.round((Date.UTC(y + n + 1, m - 1, d) - Date.UTC(y + n, m - 1, d)) / DAY_MS));
    lengths.push(year);
    left -= year;
  }
  return lengths;
})();
