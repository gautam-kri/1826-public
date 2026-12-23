import { describe, expect, it } from "vitest";

import { sprintLanes } from "@/lib/engine/desk";
import { gridCodes, playHistory } from "@/lib/engine/game";
import { climbStart, formatCap, pickUnderCap, readWorkCap, workCapFor, type CapLane } from "@/lib/engine/workcap";

const RULE = { from: "2025-07-03", minutes: 300, rampTo: 480, stepMinutes: 30, everyDays: 3, until: null };

describe("the work cap", () => {
  it("reads the rule, filling what is left out", () => {
    expect(readWorkCap({ from: "2025-07-03", minutes: 300, rampTo: 480 })).toEqual(RULE);
    expect(readWorkCap(null)).toBeNull();
    expect(readWorkCap({ minutes: 300 })).toBeNull();
    expect(readWorkCap({ from: "2025-07-03", minutes: 300, rampTo: 200 })?.rampTo).toBe(300);
  });

  it("holds five hours until there is a date to climb from, however long that takes", () => {
    expect(workCapFor("2025-07-02", RULE, new Set())).toBeNull();
    expect(workCapFor("2025-07-03", RULE, new Set())).toBe(300);
    expect(workCapFor("2025-08-20", RULE, new Set())).toBe(300);
  });

  it("climbs half an hour every three days from the day after the date and the sick days after it, to eight hours", () => {
    const rule = { ...RULE, until: "2025-07-09" };
    const sick = new Set(["2025-07-09", "2025-07-10", "2025-07-11"]);
    expect(climbStart(rule, sick)).toBe("2025-07-12");
    expect(workCapFor("2025-07-08", rule, sick)).toBe(300);
    expect(workCapFor("2025-07-12", rule, sick)).toBe(300);
    expect(workCapFor("2025-07-14", rule, sick)).toBe(300);
    expect(workCapFor("2025-07-15", rule, sick)).toBe(330);
    expect(workCapFor("2025-07-18", rule, sick)).toBe(360);
    expect(workCapFor("2025-07-30", rule, sick)).toBe(480);
    expect(workCapFor("2025-10-01", rule, sick)).toBe(480);
    // No sick days after it: the climb starts the next day.
    expect(climbStart(rule, new Set())).toBe("2025-07-10");
  });

  it("says a cap as he would", () => {
    expect(formatCap(300)).toBe("5 h");
    expect(formatCap(330)).toBe("5 h 30 min");
    expect(formatCap(45)).toBe("45 min");
  });
});

describe("fitting the lanes under the cap", () => {
  const order = (orderDay: string, minutes: number) => ({ orderDay, item: `${orderDay}:${minutes}`, minutes });
  const lane = (name: string, orders: Array<{ orderDay: string; item: string; minutes: number }>, extra: Partial<CapLane<string>> = {}): CapLane<string> => ({
    lane: name,
    owed: orders,
    available: true,
    ...extra,
  });

  it("takes the oldest orders first, one a lane, skipping what does not fit", () => {
    const lanes = [
      lane("A", [order("2025-07-02", 180)]),
      lane("B", [order("2025-07-01", 180)]),
      lane("C", [order("2025-07-01", 120)]),
      lane("E", [order("2025-07-01", 75)]),
      lane("F", [order("2025-07-01", 60)]),
    ];
    // B (oldest, first in the lanes' order) takes 180, C does not fit the 100 left, E does, then 25 is too little for F.
    expect(pickUnderCap(lanes, 280).map((p) => p.lane)).toEqual(["B", "E"]);
  });

  it("keeps Block D behind Block B's order of the same day", () => {
    const lanes = [lane("B", [order("2025-07-01", 180)]), lane("D", [order("2025-07-01", 60)], { after: "B" })];
    expect(pickUnderCap(lanes, 100).map((p) => p.lane)).toEqual([]);
    expect(pickUnderCap(lanes, 240).map((p) => p.lane)).toEqual(["B", "D"]);
    // B already further on: D is free to catch up.
    expect(pickUnderCap([lane("B", [order("2025-07-03", 180)]), lane("D", [order("2025-07-01", 60)], { after: "B" })], 100).map((p) => p.lane)).toEqual(["D"]);
  });

  it("skips a lane whose slot is taken, and never runs one far ahead of the rest", () => {
    const lanes = [lane("A", [order("2025-07-01", 180)], { available: false }), lane("F", [order("2025-07-09", 60)]), lane("E", [order("2025-07-03", 75)])];
    expect(pickUnderCap(lanes, 300, 3).map((p) => p.lane)).toEqual(["E"]);
  });
});

describe("The sprint under the cap", () => {
  it("puts each boss fight in lane A and each reference sheet in lane F at its Sunday, the boss with its pass mark", () => {
    const lanes = sprintLanes({ capped: true });
    const boss = lanes.A.find((o) => o.orderDay === "2025-07-06");
    expect(boss?.task.title).toBe("BOSS: Scale and bearings");
    expect(boss?.companion?.ref).toBe("BOSS_PASS");
    expect(boss?.companion?.target?.min).toBe(18);
    // After Saturday's lectures, before Monday's.
    const days = lanes.A.map((o) => o.orderDay);
    expect(days.indexOf("2025-07-06")).toBe(days.indexOf("2025-07-05") + 1);
    expect(lanes.F.find((o) => o.orderDay === "2025-07-13")?.task.title).toContain("reference sheet 2 of 4");
    // Uncapped, the Sundays keep them.
    expect(sprintLanes().A.some((o) => o.orderDay === "2025-07-06")).toBe(false);
  });
});

describe("sick days", () => {
  it("are their own colour on the grid, past, today and to come, and count like leave", () => {
    const leave = new Set(["2025-07-01", "2025-07-02", "2025-07-04", "2025-07-09"]);
    const sick = new Set(["2025-07-01", "2025-07-02", "2025-07-09"]);
    const { codes } = gridCodes("2025-07-01", 10, "2025-07-02", new Map(), leave, { sick });
    expect(codes).toBe("mmfqffffnf");
    const h = playHistory({ totals: new Map(), leave, sick, firstDay: "2025-07-01", today: "2025-07-03" });
    expect(h.days.map((d) => d.colour)).toEqual(["sick", "sick", "today"]);
    expect(h.redDays).toBe(0);
  });
});
