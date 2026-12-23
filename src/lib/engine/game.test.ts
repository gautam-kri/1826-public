import { describe, expect, it } from "vitest";

import { addDays } from "@/lib/engine/dates";
import {
  beforeGameColour,
  chestXp,
  completionOf,
  countRatio,
  dayColour,
  deskRank,
  earnedAchievements,
  expectedScore,
  ghostAt,
  gradeOf,
  gridCodes,
  inPreseason,
  isCrit,
  levelFromXp,
  playHistory,
  ratingDelta,
  skillLevel,
  skillXpForLevel,
  taskXp,
  tickedShare,
  ticksToBlue,
  tierOf,
  xpForLevel,
  type DayResult,
  type DayTotals,
} from "@/lib/engine/game";

/** A day of ten tasks: `done` of `of` minutes ticked, and the same share of the tasks. */
function totals(day: string, done: number, of = 100, xp = done): DayTotals {
  return { day, minutes: of, doneMinutes: done, xp, n: 10, nDone: Math.floor((10 * done) / of), nRoutine: 0, nRoutineDone: 0, lastDoneAt: null, skills: { desk: xp } };
}

describe("a day's colour and grade", () => {
  it("weighs completion by time", () => {
    expect(completionOf(totals("2025-07-01", 60))).toBe(0.6);
    expect(completionOf(undefined)).toBeNull();
  });

  it("is blue from half the work, red below, pink on leave", () => {
    expect(dayColour("2025-07-01", "2025-07-05", totals("2025-07-01", 50), false)).toBe("blue");
    expect(dayColour("2025-07-01", "2025-07-05", totals("2025-07-01", 49), false)).toBe("red");
    expect(dayColour("2025-07-01", "2025-07-05", undefined, false)).toBe("red");
    expect(dayColour("2025-07-01", "2025-07-05", undefined, true)).toBe("leave");
    expect(dayColour("2025-07-09", "2025-07-05", undefined, true)).toBe("leave");
    expect(dayColour("2025-07-09", "2025-07-05", undefined, false)).toBe("future");
  });

  it("takes its colour from the count of tasks, its percent from time, and green when all are ticked", () => {
    // Three of four tasks, but only the short ones: 30% of the time, blue all the same.
    const short = { day: "2025-07-01", minutes: 100, doneMinutes: 30, xp: 10, n: 4, nDone: 3, nRoutine: 0, nRoutineDone: 0, lastDoneAt: null, skills: {} };
    expect(completionOf(short)).toBe(0.3);
    expect(dayColour("2025-07-01", "2025-07-05", short, false)).toBe("blue");
    expect(dayColour("2025-07-01", "2025-07-05", { ...short, nDone: 4, doneMinutes: 100 }, false)).toBe("green");
    expect(dayColour("2025-07-01", "2025-07-05", { ...short, nDone: 1, doneMinutes: 90 }, false)).toBe("red");
  });

  it("counts a routine as half a task toward the colour", () => {
    // Eight routines and eight tasks; every routine ticked, no task: a third, red.
    const routinesOnly: DayTotals = { day: "2025-07-02", minutes: 600, doneMinutes: 120, xp: 0, n: 16, nDone: 8, nRoutine: 8, nRoutineDone: 8, lastDoneAt: null, skills: {} };
    expect(countRatio(routinesOnly)).toBeCloseTo(1 / 3);
    expect(dayColour("2025-07-02", "2025-07-05", routinesOnly, false)).toBe("red");
    // Every routine and two tasks: half, blue.
    expect(dayColour("2025-07-02", "2025-07-05", { ...routinesOnly, nDone: 10 }, false)).toBe("blue");
    // Everything: green.
    expect(countRatio({ ...routinesOnly, nDone: 16 })).toBe(1);
    const list = [
      { source: "routine", done: true },
      { source: "routine", done: true },
      { source: "desk", done: false },
      { source: "desk", done: false },
    ];
    expect(tickedShare(list)).toBeCloseTo(1 / 3);
    // One task more makes it blue; the routines are already in.
    expect(ticksToBlue(list)).toBe(1);
    expect(ticksToBlue([{ source: "routine", done: false }, { source: "routine", done: false }, { source: "manual", done: false }])).toBe(1);
    expect(ticksToBlue([{ source: "desk", done: true }, { source: "routine", done: false }])).toBe(0);
  });

  it("grades like a rhythm game", () => {
    expect(gradeOf(1)).toBe("S");
    expect(gradeOf(0.9)).toBe("A");
    expect(gradeOf(0.75)).toBe("B");
    expect(gradeOf(0.5)).toBe("C");
    expect(gradeOf(0.2)).toBe("D");
  });
});

describe("XP", () => {
  it("is about 10 an hour unless the plan says otherwise", () => {
    expect(taskXp(60)).toBe(10);
    expect(taskXp(1)).toBe(2);
    expect(taskXp(600)).toBe(40);
    expect(taskXp(180, 30)).toBe(30);
  });

  it("makes crits and chests stable for the same task and day", () => {
    expect(isCrit("abc")).toBe(isCrit("abc"));
    const chest = chestXp("2025-07-01");
    expect(chest).toBe(chestXp("2025-07-01"));
    expect(chest).toBeGreaterThanOrEqual(20);
    expect(chest).toBeLessThanOrEqual(120);
  });

  it("levels quickly at first and slowly later", () => {
    expect(levelFromXp(0).level).toBe(1);
    expect(levelFromXp(xpForLevel(10)).level).toBe(10);
    expect(levelFromXp(xpForLevel(10) - 1).level).toBe(9);
    expect(xpForLevel(3) - xpForLevel(2)).toBeLessThan(xpForLevel(31) - xpForLevel(30));
  });

  it("grinds skills on RuneScape's curve", () => {
    expect(skillXpForLevel(1)).toBe(0);
    expect(skillLevel(skillXpForLevel(50)).level).toBe(50);
    expect(skillLevel(10_000_000).level).toBe(99);
  });

  it("names the Desk rank from Desk XP", () => {
    expect(deskRank(0).name).toBe("Visitor");
    expect(deskRank(5000).name).toBe("Cartographer");
    expect(deskRank(5000).next?.name).toBe("Senior Cartographer");
  });
});

describe("the rating", () => {
  it("expects more the higher you are", () => {
    expect(expectedScore(1000)).toBe(0.5);
    expect(expectedScore(1500)).toBe(0.75);
    expect(expectedScore(2400)).toBe(0.95);
  });

  it("moves like Elo, harder during placement", () => {
    expect(ratingDelta(1000, 1, false)).toBe(20);
    expect(ratingDelta(1000, 0, false)).toBe(-20);
    expect(ratingDelta(1000, 1, true)).toBe(32);
    expect(ratingDelta(1500, 0.75, false)).toBe(0);
  });

  it("names tiers like chess classes", () => {
    expect(tierOf(999).name).toBe("Novice");
    expect(tierOf(1450).name).toBe("Class C");
    expect(tierOf(2050).name).toBe("Expert");
    expect(tierOf(1450).next?.name).toBe("Class B");
  });
});

describe("playHistory", () => {
  const first = "2025-07-01";
  const days = (pattern: number[]) => {
    const map = new Map<string, DayTotals>();
    pattern.forEach((done, i) => {
      const day = addDays(first, i);
      map.set(day, totals(day, done));
    });
    return map;
  };

  it("counts streaks, the stop-loss and chests, and skips leave", () => {
    // blue, blue, red, red, leave, today (blue so far)
    const map = days([100, 60, 10, 0, 0, 70]);
    const h = playHistory({ totals: map, leave: new Set(["2025-07-05"]), firstDay: first, today: "2025-07-06" });
    expect(h.days.map((d) => d.colour)).toEqual(["green", "blue", "red", "red", "leave", "today"]);
    expect(h.longestStreak).toBe(2);
    expect(h.streak).toBe(1);
    expect(h.redRun).toBe(2);
    expect(h.stopLoss).toBe(true);
    expect(h.sDays).toBe(1);
    expect(h.days[0].bonus.fullClear).toBe(25);
    expect(h.days[0].bonus.chest).toBe(chestXp(first));
    expect(h.days[1].bonus.chest).toBe(0);
    // The provisional rating counts today; the settled one does not.
    expect(h.liveRating).not.toBe(h.rating);
  });

  it("counts a day with nothing on it as zero", () => {
    const h = playHistory({ totals: new Map(), leave: new Set(), firstDay: first, today: "2025-07-03" });
    expect(h.days.slice(0, 2).map((d) => d.colour)).toEqual(["red", "red"]);
    expect(h.rating).toBeLessThan(1000);
  });

  it("starts the game on its first day, whatever was ticked before", () => {
    const map = new Map<string, DayTotals>([["2025-06-28", totals("2025-06-28", 100)], ["2025-06-29", totals("2025-06-29", 100)]]);
    const before = playHistory({ totals: map, leave: new Set(), firstDay: "2025-06-27", today: "2025-06-29" });
    expect(before.days).toEqual([]);
    expect(before.xpFromDays).toBe(0);
    const after = playHistory({ totals: map, leave: new Set(), firstDay: "2025-06-27", today: "2025-07-01" });
    expect(after.days.map((d) => d.day)).toEqual(["2025-07-01"]);
  });

  it("pays the streak bonus every seventh blue day", () => {
    const h = playHistory({ totals: days([60, 60, 60, 60, 60, 60, 60]), leave: new Set(), firstDay: first, today: "2025-07-08" });
    expect(h.days[6].bonus.streak).toBe(100);
    expect(h.longestStreak).toBe(7);
  });
});

describe("achievements and the ghost", () => {
  it("awards from counters and history", () => {
    const history = playHistory({ totals: new Map(), leave: new Set(), firstDay: null, today: "2025-07-01" });
    const earned = earnedAchievements({
      history,
      level: 1,
      counters: { league_solved: { sum: 9, max: 3 }, league_rating: { sum: 2500, max: 1290 }, drill_best: { sum: 120, max: 41 } },
      funDone: 1,
      classicsDone: 0,
      goalTicks: {},
      leaves: 0,
      anyTick: true,
      earlyClear: false,
    }).map((a) => a.key);
    expect(earned).toEqual(expect.arrayContaining(["first_tick", "league_first", "league_1200", "drill_40", "fun_1"]));
    // A rating is the best reading, never the readings added up.
    expect(earned).not.toContain("league_1400");
    expect(earned).not.toContain("drill_50");
  });

  it("races today against the average of recent days", () => {
    const ghost = ghostAt(600, [
      [
        { minutes: 60, doneMin: 500 },
        { minutes: 60, doneMin: 700 },
      ],
      [
        { minutes: 60, doneMin: null },
        { minutes: 60, doneMin: null },
      ],
    ]);
    expect(ghost).toBeCloseTo(0.25);
  });
});

describe("levelTitle", () => {
  it("names the level and the next title up", async () => {
    const { levelTitle } = await import("@/lib/engine/game");
    expect(levelTitle(1)).toEqual({ title: "NPC", next: { from: 3, title: "Background character" } });
    expect(levelTitle(10).title).toBe("Main character");
    expect(levelTitle(99)).toEqual({ title: "Myth", next: null });
  });
});

describe("the pre-season", () => {
  it("is the three days before the game", () => {
    expect(inPreseason("2025-06-27")).toBe(false);
    expect(inPreseason("2025-06-28")).toBe(true);
    expect(inPreseason("2025-06-30")).toBe(true);
    expect(inPreseason("2025-07-01")).toBe(false);
  });

  it("shows its days blue, green once its list is done, and earlier days red", () => {
    const results = new Map<string, DayResult>();
    const start = "2025-06-26";
    const grid = (today: string, done: boolean) => gridCodes(start, 7, today, results, new Set(), { preseasonDone: done }).codes;
    // 26, 27 June red; 28, 29 blue; 30 today; then to come.
    expect(grid("2025-06-30", false)).toBe("rrbbtff");
    expect(grid("2025-06-30", true)).toBe("rrggtff");
    expect(grid("2025-06-28", false)).toBe("rrtffff");
    expect(beforeGameColour("2025-06-29", new Set(), false)).toBe("blue");
    expect(beforeGameColour("2025-06-29", new Set(), true)).toBe("green");
    expect(beforeGameColour("2025-06-27", new Set(), true)).toBe("red");
    expect(beforeGameColour("2025-06-01", new Set(["2025-06-01"]), false)).toBe("leave");
  });

  it("gives a day before the game the colour he set, and ignores one set after it starts", () => {
    const marked = new Map<string, "green" | "blue" | "red">([
      ["2025-04-10", "blue"],
      ["2025-04-11", "blue"],
      ["2025-07-02", "green"],
    ]);
    expect(gridCodes("2025-04-09", 4, "2025-04-20", new Map(), new Set(), { marked }).codes).toBe("rbbr");
    expect(gridCodes("2025-07-01", 2, "2025-07-05", new Map(), new Set(), { marked }).codes).toBe("rr");
    expect(beforeGameColour("2025-04-10", new Set(), false, marked)).toBe("blue");
    expect(beforeGameColour("2025-04-12", new Set(), false, marked)).toBe("red");
  });
});
