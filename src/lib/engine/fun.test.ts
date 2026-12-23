import { describe, expect, it } from "vitest";

import { adjustedKcal, KCAL_FLOOR } from "@/lib/engine/diet";
import { funCompletion, funDoneCount, funProgress, sortFun, type FunNode } from "@/lib/engine/fun";
import { leaveImpact } from "@/lib/engine/impact";

const item = (id: string, parentId: string | null, doneOn: string | null, sort = 0): FunNode => ({
  id,
  parentId,
  title: id,
  doneOn,
  sort,
  createdAt: null,
});

describe("the Fun tab", () => {
  const nodes = [
    item("balloon", null, null, 1),
    item("bridges", null, null, 2),
    item("b1", "bridges", "2025-07-01"),
    item("b2", "bridges", null),
    item("ferry", null, "2025-06-08"),
    item("lighthouse", null, "2025-06-19"),
  ];
  const progress = funProgress(nodes);

  it("makes a main thing as done as its sub-things", () => {
    expect(progress.get("bridges")).toBe(0.5);
    expect(progress.get("ferry")).toBe(1);
  });

  it("puts finished first, newest first, then part-done, then the rest", () => {
    const top = sortFun(
      nodes.filter((n) => !n.parentId),
      progress,
    ).map((n) => n.id);
    expect(top).toEqual(["lighthouse", "ferry", "bridges", "balloon"]);
  });

  it("measures how maxed out the tab is", () => {
    expect(funCompletion(nodes, progress)).toBeCloseTo((0 + 0.5 + 1 + 1) / 4);
    expect(funDoneCount(nodes)).toBe(3);
  });
});

describe("the calorie line", () => {
  it("pays an overshoot back over three days, never below the floor", () => {
    expect(adjustedKcal(2000, [2600, null, null])).toEqual({ target: 1800, carry: 200 });
    expect(adjustedKcal(2000, [4000, 4000, 4000]).target).toBe(Math.max(KCAL_FLOOR, 1600));
    expect(adjustedKcal(2000, [1500, 1800, null]).target).toBe(2000);
  });
});

describe("what leave costs", () => {
  it("adds up minutes by goal, counters, notable tasks and campaign slip", () => {
    const impact = leaveImpact(
      [
        { day: "2025-07-14", source: "desk", ref: "E", title: "4 applications", minutes: 90, xp: 15, rootTitle: "Career", effects: [{ counter: "applications", amount: 4 }] },
        { day: "2025-07-13", source: "desk", ref: "BOSS", title: "BOSS: The course's midterm", minutes: 120, xp: 40, rootTitle: "Career", effects: [] },
        { day: "2025-07-14", source: "campaign", ref: "c1:3", title: "Ukulele", minutes: 30, xp: 5, rootTitle: "Curious mind", effects: [], campaignId: "c1" },
      ],
      2,
    );
    expect(impact.minutes).toBe(240);
    expect(impact.byGoal[0]).toEqual({ goal: "Career", minutes: 210, tasks: 2 });
    expect(impact.counters).toEqual({ applications: 4 });
    expect(impact.notable).toEqual([{ day: "2025-07-13", title: "BOSS: The course's midterm" }]);
    expect(impact.campaignSlip).toEqual({ c1: 1 });
  });
});
