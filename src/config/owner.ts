/**
 * Everything about whose plan this is, in one place. The person below is
 * invented: Tobias Quill does not exist, and neither do the studios, courses
 * and competitions in his plan. To make the app yours, change this file, then
 * the plan itself (lib/engine/desk.ts, ramp.ts, league.ts and hunt.ts) and the
 * starting goals (lib/life/seed.ts).
 *
 * Plain data, no imports: the browser, the server and the tests all read it.
 */

export const OWNER = {
  name: "Tobias Quill",
  firstName: "Tobias",
  /** What Butler calls him. */
  address: "sir",
  /** One or two sentences for the model, so its answers fit the person. */
  about:
    "Tobias is an invented person: an apprentice map-maker who draws, measures and writes about places. His plan is to win a studio placement and one day be a staff cartographer at Meridian & Quay, a made-up map house.",
} as const;

export const WINDOW = {
  /** Day 1. */
  start: "2025-01-06",
  /** How many days the plan runs: 1,826 is five years with one leap day. */
  days: 1826,
  /** Every "day" begins and ends at midnight here. */
  timeZone: "Africa/Nairobi",
} as const;

/** How numbers and dates are written, and the money Butler's costs are shown in. */
export const LOCALE = "en-GB";
export const CURRENCY = { code: "EUR", symbol: "€", perUsd: 0.9, words: "euros" } as const;

/** What Butler may spend on Claude in a month, in CURRENCY, until the settings say otherwise. */
export const BUTLER_CAP = 15;

/**
 * The career plan's phases, first and last days (lib/engine/desk.ts). The
 * sprint is one calendar month; the rest may be any length.
 */
export const PHASES = {
  /** A few days with one short list and no clock, before the game counts. */
  warmUpFirst: "2025-06-28",
  /** The first day that earns XP, a rating and a streak. */
  gameStart: "2025-07-01",
  sprintFirst: "2025-07-01",
  sprintLast: "2025-07-31",
  /** Days off in the sprint are made up in this week. */
  overflowFirst: "2025-08-01",
  overflowLast: "2025-08-07",
  /** The reset: a few hours a day from queues, in place of the sprint's blocks. */
  resetFirst: "2025-07-14",
  /** One day of it written out in full, before the counting starts. */
  resetWholeDay: "2025-07-21",
  /** From here the reset's hours are counted toward the sprint's last day. */
  resetCountedFrom: "2025-07-22",
  resetLast: "2025-08-07",
  termFirst: "2025-08-08",
  termLast: "2025-11-30",
  placementFirst: "2025-12-01",
  placementLast: "2026-03-31",
  laterFirst: "2026-04-01",
  laterLast: "2026-07-31",
} as const;

/** The day the demo always shows, whatever today's date is (lib/clock.ts). */
export const DEMO_DAY = "2025-07-24";
