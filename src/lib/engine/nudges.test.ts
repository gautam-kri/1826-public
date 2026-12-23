import { describe, expect, it } from "vitest";

import { computeNudges, inQuietHours, listCompletion, nudgeKey, type NudgeInput, type NudgeTask } from "@/lib/engine/nudges";

const task = (title: string, minutes: number, done = false, startMin: number | null = null, kind = "task", source = "desk"): NudgeTask => ({
  title,
  minutes,
  done,
  startMin,
  kind,
  source,
});

function input(nowMin: number, over: Partial<NudgeInput> = {}): NudgeInput {
  return {
    now: new Date("2025-07-02T12:00:00+03:00"),
    day: "2025-07-02",
    nowMin,
    dayIndex: 178,
    settings: { quietStartMin: 1410, quietEndMin: 480, morningMin: 510, sleepMin: 1350 },
    tasks: [
      task("Block A", 120, false, 420),
      task("Workout", 45, false, 1125, "task", "routine"),
      task("Stretch", 10, true, 395, "task", "routine"),
      task("Eat under 2,300 kcal", 10, false, null, "target", "routine"),
    ],
    onLeave: false,
    quote: "Ship the first block before breakfast.",
    streak: 3,
    preseason: false,
    alreadySent: new Set(),
    ...over,
  };
}

describe("nudges", () => {
  it("sends the morning list once, with the quote and the first timed task", () => {
    const [morning] = computeNudges(input(515));
    expect(morning.kind).toBe("morning");
    expect(morning.body).toContain("Ship the first block");
    expect(morning.body).toContain("Block A at 07:00");
    expect(computeNudges(input(515, { alreadySent: new Set([nudgeKey("morning", "2025-07-02")]) }))).toEqual([]);
  });

  it("says what is left two hours before lights out, and warns late on a red day, routines counting half", () => {
    const evening = computeNudges(input(1235)).find((n) => n.kind === "evening");
    expect(evening?.title).toBe("Red so far: 3 left");
    const late = computeNudges(input(1310)).find((n) => n.kind === "late");
    // Ticked: one routine (0.5) of 2.5; blue needs 1.25, so Block A alone does it.
    expect(late?.body).toContain("1 more tick makes today blue and keep the 3-day streak");
    expect(late?.body).toContain("Start with Block A");
  });

  it("stays silent on leave, in quiet hours and with nothing left", () => {
    expect(computeNudges(input(515, { onLeave: true }))).toEqual([]);
    expect(computeNudges(input(1420))).toEqual([]);
    const allDone = input(1235, { tasks: [task("A", 30, true)] });
    expect(computeNudges(allDone)).toEqual([]);
  });

  it("in the pre-season, sends only the morning's list before the game", () => {
    const pre = { day: "2025-06-29", preseason: true, tasks: [task("Order the books", 15), task("Make the League account", 15, true)] };
    const [morning] = computeNudges(input(515, pre));
    expect(morning.kind).toBe("morning");
    expect(morning.body).toContain("1 thing left before 1 July: Order the books");
    expect(computeNudges(input(1235, pre))).toEqual([]);
    expect(computeNudges(input(1310, pre))).toEqual([]);
  });

  it("measures the list by time", () => {
    expect(listCompletion([task("A", 90, true), task("B", 30)])).toBeCloseTo(0.75);
    expect(inQuietHours(30, 1410, 480)).toBe(true);
    expect(inQuietHours(600, 1410, 480)).toBe(false);
  });
});
