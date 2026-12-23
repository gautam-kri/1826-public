import { describe, expect, it } from "vitest";

import { START_DATE, TOTAL_DAYS } from "@/lib/constants";
import {
  addDays,
  allDays,
  dayFraction,
  dayIndex,
  daysBetween,
  daysLeft,
  elapsedFraction,
  elapsedPercent,
  formatClock,
  formatDayLabel,
  formatHM,
  formatHMS,
  formatRange,
  localDay,
  localMidnight,
  minutesOfDay,
  monthStart,
  msLeftToday,
  parseClock,
  msSinceMidnight,
} from "@/lib/engine/dates";

/** The demo lives at UTC+3 with no DST, so midnight there is 21:00 UTC the previous day. */
const DAY1_MIDNIGHT = new Date("2025-01-05T21:00:00.000Z");
const DEADLINE = new Date("2030-01-05T21:00:00.000Z");

describe("localMidnight / localDay", () => {
  it("anchors a day at 21:00 UTC the previous day", () => {
    expect(localMidnight("2025-01-06").toISOString()).toBe("2025-01-05T21:00:00.000Z");
  });

  it("rolls the day over at local midnight, not UTC midnight", () => {
    expect(localDay(new Date("2025-01-05T20:59:59.999Z"))).toBe("2025-01-05");
    expect(localDay(new Date("2025-01-05T21:00:00.000Z"))).toBe("2025-01-06");
    // 23:00 UTC is already the next day there.
    expect(localDay(new Date("2025-01-06T23:00:00.000Z"))).toBe("2025-01-07");
  });
});

describe("daysBetween / addDays", () => {
  it("counts exactly 1826 days from the start to the deadline", () => {
    expect(daysBetween(START_DATE, "2030-01-06")).toBe(TOTAL_DAYS);
  });

  it("handles leap days", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2028-02-29", 1)).toBe("2028-03-01");
    expect(daysBetween("2027-06-15", "2028-06-15")).toBe(366);
  });

  it("goes backwards", () => {
    expect(addDays("2025-01-01", -1)).toBe("2024-12-31");
    expect(daysBetween("2025-01-07", "2025-01-06")).toBe(-1);
  });
});

describe("dayIndex", () => {
  it("makes 2025-01-06 day 1", () => {
    expect(dayIndex("2025-01-06")).toBe(1);
    expect(dayIndex(DAY1_MIDNIGHT)).toBe(1);
  });

  it("makes 2030-01-05 the last day and the deadline day 1827", () => {
    expect(dayIndex("2030-01-05")).toBe(TOTAL_DAYS);
    expect(dayIndex("2030-01-06")).toBe(TOTAL_DAYS + 1);
  });

  it("is non-positive before the start", () => {
    expect(dayIndex("2025-01-05")).toBe(0);
    expect(dayIndex("2024-12-27")).toBe(-9);
  });

  it("uses the local day, not the UTC day", () => {
    // 21:30 UTC on 2025-01-06 is already 2025-01-07 there -> day 2.
    expect(dayIndex(new Date("2025-01-06T21:30:00.000Z"))).toBe(2);
  });
});

describe("daysLeft", () => {
  it("starts at 1826 and ends at 1", () => {
    expect(daysLeft("2025-01-06")).toBe(1826);
    expect(daysLeft("2025-01-07")).toBe(1825);
    expect(daysLeft("2030-01-05")).toBe(1);
  });

  it("clamps at both ends", () => {
    expect(daysLeft("2030-01-06")).toBe(0);
    expect(daysLeft("2032-05-01")).toBe(0);
    expect(daysLeft("2020-01-01")).toBe(TOTAL_DAYS);
  });
});

describe("minutesOfDay / msSinceMidnight / msLeftToday", () => {
  it("is 0 at local midnight", () => {
    expect(minutesOfDay(DAY1_MIDNIGHT)).toBe(0);
    expect(msSinceMidnight(DAY1_MIDNIGHT)).toBe(0);
    expect(msLeftToday(DAY1_MIDNIGHT)).toBe(86_400_000);
  });

  it("reads 03:00 at UTC midnight", () => {
    expect(minutesOfDay(new Date("2025-01-06T00:00:00.000Z"))).toBe(180);
  });

  it("reads 23:59 one minute before the roll-over", () => {
    expect(minutesOfDay(new Date("2025-01-06T20:59:00.000Z"))).toBe(1439);
  });

  it("drains dayFraction from 0 to 1", () => {
    expect(dayFraction(DAY1_MIDNIGHT)).toBe(0);
    expect(dayFraction(new Date("2025-01-06T09:00:00.000Z"))).toBeCloseTo(0.5, 10);
  });
});

describe("elapsedFraction / elapsedPercent", () => {
  it("is 0 at the start and 1 at the deadline", () => {
    expect(elapsedFraction(DAY1_MIDNIGHT)).toBe(0);
    expect(elapsedFraction(DEADLINE)).toBe(1);
  });

  it("clamps outside the window", () => {
    expect(elapsedFraction(new Date("2020-01-01T00:00:00.000Z"))).toBe(0);
    expect(elapsedFraction(new Date("2040-01-01T00:00:00.000Z"))).toBe(1);
  });

  it("is half-way at the local midnight opening day 914", () => {
    const half = new Date((DAY1_MIDNIGHT.getTime() + DEADLINE.getTime()) / 2);
    expect(elapsedFraction(half)).toBeCloseTo(0.5, 12);
    // 1826 is even, so the midpoint is exactly 913 days after day 1 begins.
    expect(dayIndex(half)).toBe(914);
    expect(minutesOfDay(half)).toBe(0);
  });

  it("renders exactly five decimal places", () => {
    const s = elapsedPercent(new Date("2025-01-07T00:00:00.000Z"));
    expect(s.split(".")[1]).toHaveLength(5);
    expect(Number(s)).toBeGreaterThan(0);
    expect(Number(s)).toBeLessThan(1);
  });
});

describe("formatting", () => {
  it("formats HH:MM:SS", () => {
    expect(formatHMS(0)).toBe("00:00:00");
    expect(formatHMS(-5)).toBe("00:00:00");
    expect(formatHMS(3_661_000)).toBe("01:01:01");
    expect(formatHMS(86_399_000)).toBe("23:59:59");
  });

  it("formats durations in hours and minutes", () => {
    expect(formatHM(0)).toBe("0m");
    expect(formatHM(45)).toBe("45m");
    expect(formatHM(320)).toBe("5h 20m");
    expect(formatHM(125)).toBe("2h 05m");
  });

  it("formats clock times and ranges", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(570)).toBe("09:30");
    expect(formatClock(1440)).toBe("24:00");
    expect(formatRange(570, 660)).toBe("09:30–11:00");
  });

  it("parses clock times back to minutes", () => {
    expect(parseClock("00:00")).toBe(0);
    expect(parseClock("09:30")).toBe(570);
    expect(parseClock("23:59")).toBe(1439);
    expect(parseClock("24:00")).toBe(1440);
    // A time input cannot express 24:00, so a zero end means end of day.
    expect(parseClock("00:00", true)).toBe(1440);
    expect(parseClock("00:00", false)).toBe(0);
  });

  it("rejects anything that is not a time", () => {
    expect(parseClock("")).toBeNull();
    expect(parseClock("9:5")).toBeNull();
    expect(parseClock("25:00")).toBeNull();
    expect(parseClock("12:60")).toBeNull();
    expect(parseClock("24:01")).toBeNull();
    expect(parseClock("noon")).toBeNull();
  });

  it("round-trips through formatClock", () => {
    for (const m of [0, 1, 330, 719, 720, 1439, 1440]) {
      expect(parseClock(formatClock(m))).toBe(m);
    }
  });

  it("labels days and months", () => {
    expect(formatDayLabel("2025-01-06")).toBe("Mon 6 Jan 2025");
    expect(monthStart("2025-09-23")).toBe("2025-09-01");
  });
});

describe("allDays", () => {
  it("covers the whole window exactly once", () => {
    const days = allDays();
    expect(days).toHaveLength(TOTAL_DAYS);
    expect(days[0]).toBe("2025-01-06");
    expect(days[TOTAL_DAYS - 1]).toBe("2030-01-05");
    expect(new Set(days).size).toBe(TOTAL_DAYS);
  });
});
