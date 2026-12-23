import { describe, expect, it } from "vitest";

import {
  buildTree,
  computeProgress,
  contribution,
  effortFill,
  EFFORT_CAP,
  meterPoints,
  paceFraction,
  remainingMinutes,
  rootOf,
  withEffects,
  type GoalNode,
  type ProgressInputs,
} from "@/lib/engine/goals";

function node(partial: Partial<GoalNode> & Pick<GoalNode, "id" | "model">): GoalNode {
  return {
    key: partial.id,
    parentId: null,
    category: "main",
    title: partial.id,
    unit: null,
    startValue: null,
    targetValue: null,
    currentValue: null,
    estHours: null,
    weight: 1,
    status: "active",
    doneAt: null,
    meta: {},
    sort: 0,
    ...partial,
  };
}

const empty: ProgressInputs = { totals: new Map(), counters: {}, fun: 0 };

describe("effortFill", () => {
  it("fills 90% of the cap at the estimate and never reaches the cap", () => {
    expect(effortFill(100, 100)).toBeCloseTo(EFFORT_CAP * (1 - Math.exp(-2.3)), 5);
    expect(effortFill(100_000, 100)).toBeLessThanOrEqual(EFFORT_CAP);
    expect(effortFill(0, 100)).toBe(0);
  });
});

describe("computeProgress", () => {
  const tree = buildTree([
    node({ id: "mind", model: "checklist" }),
    node({ id: "go", parentId: "mind", model: "metric", startValue: 1200, targetValue: 2000, weight: 2 }),
    node({ id: "knots", parentId: "mind", model: "done", doneAt: "2025-07-01T00:00:00Z" }),
    node({ id: "classics", model: "checklist", category: "vault" }),
    node({ id: "serial", parentId: "classics", model: "count", targetValue: 24, currentValue: 3 }),
    node({ id: "fun", model: "fun" }),
  ]);

  it("weighs children, reads metrics, counts units on top of a starting count", () => {
    const totals = new Map([
      ["go", { minutes: 0, units: 0, value: 1600 }],
      ["serial", { minutes: 0, units: 9, value: null }],
    ]);
    const p = computeProgress(tree, { totals, counters: {}, fun: 0.25 });
    expect(p.get("go")).toBeCloseTo(0.5);
    expect(p.get("knots")).toBe(1);
    // (2 × 0.5 + 1 × 1) / 3
    expect(p.get("mind")).toBeCloseTo(2 / 3);
    expect(p.get("serial")).toBeCloseTo(12 / 24);
    expect(p.get("fun")).toBe(0.25);
  });

  it("gives a metric with no reading nothing", () => {
    expect(computeProgress(tree, empty).get("go")).toBe(0);
  });

  it("finishes a continent the Fun tab's trips have been to", () => {
    const world = buildTree([
      node({ id: "continents", model: "checklist" }),
      node({ id: "asia", parentId: "continents", model: "count", targetValue: 1, meta: { continent: "asia" }, doneAt: "2025-06-29T00:00:00Z" }),
      node({ id: "europe", parentId: "continents", model: "count", targetValue: 1, meta: { continent: "europe" } }),
      node({ id: "africa", parentId: "continents", model: "count", targetValue: 1, meta: { continent: "africa" } }),
      node({ id: "antarctica", parentId: "continents", model: "count", targetValue: 1, meta: { continent: "antarctica" } }),
    ]);
    const p = computeProgress(world, { ...empty, continents: new Set(["europe"]) });
    expect(p.get("asia")).toBe(1);
    expect(p.get("europe")).toBe(1);
    expect(p.get("africa")).toBe(0);
    expect(p.get("continents")).toBeCloseTo(2 / 4);
  });

  it("finds a goal's top-level goal", () => {
    expect(rootOf(tree, "serial")?.id).toBe("classics");
  });
});

describe("The career meters", () => {
  it("scores the pipeline from its counters", () => {
    const counters = {
      applications: { sum: 100, max: 4 },
      cold_emails: { sum: 30, max: 3 },
      conversations: { sum: 2, max: 1 },
    };
    // 50 × 100/200 + 20 × 30/150 + 30 × 2/6 = 25 + 4 + 10
    expect(meterPoints("pipeline", counters).points).toBeCloseTo(39);
  });

  it("counts a best drill score once it passes 45, and a check once it is ticked", () => {
    const counters = {
      drill_best: { sum: 300, max: 46 },
      portfolio_sheet: { sum: 1, max: 1 },
      league_rating: { sum: 2300, max: 1180 },
    };
    const parts = meterPoints("portfolio", counters).parts;
    expect(parts.find((x) => x.label.startsWith("Mental maths"))?.points).toBe(5);
    expect(parts.find((x) => x.label.startsWith("One-page portfolio"))?.points).toBe(15);
    // The best League rating counts, not the sum of the readings.
    expect(parts.find((x) => x.label.startsWith("League 1200"))?.points).toBe(0);
    expect(parts.reduce((n, x) => n + x.max, 0)).toBe(100);
  });

  it("fills a meter goal toward its target", () => {
    const tree = buildTree([node({ id: "pipe", model: "meter", targetValue: 100, meta: { meter: "pipeline" } })]);
    const p = computeProgress(tree, { totals: new Map(), counters: { applications: { sum: 200, max: 6 } }, fun: 0 });
    expect(p.get("pipe")).toBeCloseTo(0.5);
  });
});

describe("contribution", () => {
  const tree = buildTree([
    node({ id: "body", model: "checklist" }),
    node({ id: "workout", parentId: "body", model: "effort", estHours: 100 }),
  ]);
  const keys = new Map([["workout", "workout"]]);

  it("is worth less the closer an open-ended goal gets to its cap", () => {
    const fresh = computeProgress(tree, empty);
    const early = contribution(tree, empty, fresh, "workout", [{ goalKey: "workout", minutes: 45 }], keys, false);

    const late: ProgressInputs = { ...empty, totals: new Map([["workout", { minutes: 200 * 60, units: 0, value: null }]]) };
    const lateProgress = computeProgress(tree, late);
    const later = contribution(tree, late, lateProgress, "workout", [{ goalKey: "workout", minutes: 45 }], keys, false);

    expect(early.goal).toBeGreaterThan(later.goal);
    expect(early.root).toBeCloseTo(early.goal);
    expect(early.rootId).toBe("body");
  });

  it("measures a done task by taking it away", () => {
    const after = withEffects(tree, empty, [{ goalKey: "workout", minutes: 60 }], keys);
    const progress = computeProgress(tree, after);
    const c = contribution(tree, after, progress, "workout", [{ goalKey: "workout", minutes: 60 }], keys, true);
    expect(c.goal).toBeCloseTo(progress.get("workout") ?? 0);
  });

  it("adds counters, taking a score from what was entered", () => {
    const next = withEffects(tree, empty, [{ counter: "drill_best", fromValue: true }, { counter: "applications", amount: 4 }], keys, 38);
    expect(next.counters.drill_best).toEqual({ sum: 38, max: 38 });
    expect(next.counters.applications.sum).toBe(4);
  });
});

describe("paceFraction", () => {
  it("is the elapsed share of the window", () => {
    expect(paceFraction(0, 100, 25)).toBe(0.25);
    expect(paceFraction(0, 100, 200)).toBe(1);
  });
});

describe("remainingMinutes", () => {
  it("adds up episodes left, hours left and unknown parts", () => {
    const tree = buildTree([
      node({ id: "watch", model: "checklist" }),
      node({ id: "serial", parentId: "watch", model: "count", targetValue: 24, meta: { kind: "animation" } }),
      node({ id: "film", parentId: "watch", model: "count", targetValue: 1, meta: { kind: "movie" }, status: "done" }),
      node({ id: "ukulele", model: "effort", estHours: 10 }),
      node({ id: "lang", model: "checklist" }),
    ]);
    const inputs: ProgressInputs = {
      totals: new Map([
        ["serial", { minutes: 0, units: 4, value: null }],
        ["ukulele", { minutes: 120, units: 0, value: null }],
      ]),
      counters: {},
      fun: 0,
    };
    const progress = computeProgress(tree, inputs);
    expect(remainingMinutes(tree, inputs, progress, "serial")).toBe(20 * 24);
    expect(remainingMinutes(tree, inputs, progress, "film")).toBe(0);
    expect(remainingMinutes(tree, inputs, progress, "watch")).toBe(20 * 24);
    expect(remainingMinutes(tree, inputs, progress, "ukulele")).toBe(480);
    expect(remainingMinutes(tree, inputs, progress, "lang")).toBeNull();
  });
});

describe("count milestones", () => {
  it("creep up with time but only finish when counted", () => {
    const tree = buildTree([node({ id: "solve", model: "count", targetValue: 1, estHours: 8 })]);
    const worked: ProgressInputs = { totals: new Map([["solve", { minutes: 8 * 60, units: 0, value: null }]]), counters: {}, fun: 0 };
    const p = computeProgress(tree, worked).get("solve")!;
    expect(p).toBeGreaterThan(0.4);
    expect(p).toBeLessThan(0.6);
    const done: ProgressInputs = { totals: new Map([["solve", { minutes: 60, units: 1, value: null }]]), counters: {}, fun: 0 };
    expect(computeProgress(tree, done).get("solve")).toBe(1);
  });
});
