import { describe, expect, it } from "vitest";

import { attendanceSummary, isoWeekday, justEnded, startingSoon, type ClassSlot } from "@/lib/engine/classes";

const slot = (weekday: number, startMin: number, endMin: number): ClassSlot => ({
  id: `${weekday}-${startMin}`,
  course: "MA 203",
  title: null,
  room: "7/101",
  weekday,
  startMin,
  endMin,
});

describe("isoWeekday", () => {
  it("reads calendar days as Monday 1 to Sunday 7", () => {
    expect(isoWeekday("2025-05-05")).toBe(1);
    expect(isoWeekday("2025-05-08")).toBe(4);
    expect(isoWeekday("2025-05-11")).toBe(7);
  });
});

describe("class reminders", () => {
  // Thursday 8 May 2025, 08:52 in the owner's time zone.
  const now = new Date("2025-05-08T08:52:00+03:00");

  it("finds a class starting within ten minutes, today only", () => {
    const slots = [slot(4, 540, 600), slot(4, 600, 660), slot(3, 540, 600)];
    expect(startingSoon(slots, now).map((s) => s.startMin)).toEqual([540]);
  });

  it("finds a class that has just ended", () => {
    const later = new Date("2025-05-08T10:05:00+03:00");
    expect(justEnded([slot(4, 540, 600)], later)).toHaveLength(1);
    expect(justEnded([slot(4, 540, 600)], new Date("2025-05-08T10:30:00+03:00"))).toHaveLength(0);
  });
});

describe("attendanceSummary", () => {
  it("says how many can be missed at 75%", () => {
    // 18 of 20: 18 / (20 + k) >= 0.75 holds up to k = 4.
    expect(attendanceSummary("MA", 18, 20, 75).canMiss).toBe(4);
  });

  it("says how many must be attended to climb back", () => {
    // 12 of 20 = 60%: (12 + n) / (20 + n) >= 0.75 needs n = 12.
    const summary = attendanceSummary("MA", 12, 20, 75);
    expect(summary.canMiss).toBe(0);
    expect(summary.mustAttend).toBe(12);
  });

  it("has nothing to say before any class is held", () => {
    const summary = attendanceSummary("MA", 0, 0, 75);
    expect(summary.percent).toBeNull();
    expect(summary.mustAttend).toBe(0);
  });
});
