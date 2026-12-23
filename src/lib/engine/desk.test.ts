import { describe, expect, it } from "vitest";

import { addDays } from "@/lib/engine/dates";
import { deskDay } from "@/lib/engine/desk";

function sprintTotals() {
  const sum: Record<string, number> = {};
  for (let day = "2025-07-01"; day <= "2025-07-31"; day = addDays(day, 1)) {
    for (const t of deskDay(day, { original: true }).tasks) {
      for (const e of t.effects) {
        if (e.counter && !e.fromValue) sum[e.counter] = (sum[e.counter] ?? 0) + (e.amount ?? 1);
      }
    }
  }
  return sum;
}

describe("The Desk plan: the sprint", () => {
  it("lays out a block day hour by hour: Block D an hour, the field hour, Block E an hour after it", () => {
    const d = deskDay("2025-07-01");
    expect(d.phase).toBe("sprint");
    expect(d.wakeMin).toBe(390);
    expect(d.sleepMin).toBe(1350);
    expect(d.tasks.map((t) => [t.ref, t.startMin, t.minutes, t.xp])).toEqual([
      ["MM_AM", 420, 20, 5],
      ["A", 440, 180, 30],
      ["B", 640, 180, 30],
      ["C", 870, 120, 20],
      ["D", 1005, 60, 10],
      ["F", 1065, 60, 10],
      ["E", 1185, 75, 15],
      ["MM_PM", 1260, 20, 5],
    ]);
    // 5 + 30 + 30 + 20 + 10 + 10 + 15 + 5: 125 before the full-clear bonus.
    expect(d.tasks.reduce((s, t) => s + t.xp, 0)).toBe(125);
    expect(d.tasks[1].title).toBe("Block A · Theory: The Mathematics of Maps, lectures 1 and 2 + 10 exercises from chapter 1");
  });

  it("makes Sunday a boss fight", () => {
    const d = deskDay("2025-07-13");
    expect(d.label).toContain("BOSS 2");
    const pass = d.tasks.find((t) => t.ref === "BOSS_PASS");
    expect(pass?.target).toEqual({ label: "Your score", unit: "%", min: 70 });
    // 10 + 40 + 60 + 10 (reference sheet) + 25 + 10 (contest scan) + 15.
    expect(d.tasks.reduce((s, t) => s + t.xp, 0)).toBe(170);
    expect(d.tasks.map((t) => [t.ref, t.startMin])).toEqual([
      ["MM", 540],
      ["BOSS", 570],
      ["BOSS_PASS", 690],
      ["SHEET", 690],
      ["REVIEW", 750],
      ["SCAN", 765],
      ["OFF", 780],
    ]);
  });

  it("makes 6 July a catch-up Sunday: no boss, no afternoon off", () => {
    const d = deskDay("2025-07-06");
    expect(d.label).toContain("catching up 1 and 2 July");
    expect(d.tasks.map((t) => t.ref)).toEqual(["MM", "SHEET", "REVIEW", "SCAN"]);
  });

  it("gives 1 to 7 August to the sprint's overflow: the blocks but not the applications' lane, the pipeline on Tuesday and Thursday, the audit on the 7th", async () => {
    const { isOverflowLaneDay } = await import("@/lib/engine/desk");
    const fri = deskDay("2025-08-01", { original: true });
    expect(fri.phase).toBe("sprint");
    expect(fri.tasks.map((t) => t.ref)).toEqual(["MM_AM", "A", "B", "C", "D", "F", "MM_PM", "WATCH"]);
    expect(deskDay("2025-08-05", { original: true }).tasks.find((t) => t.ref === "PM")).toMatchObject({ startMin: 1185, minutes: 120 });
    expect(deskDay("2025-08-07", { original: true }).tasks.map((t) => t.ref)).toEqual(expect.arrayContaining(["AUDIT", "AUDIT_PASS"]));
    expect(deskDay("2025-07-31", { original: true }).tasks.some((t) => t.ref === "AUDIT")).toBe(false);
    expect(isOverflowLaneDay("2025-08-03")).toBe(true);
    expect(deskDay("2025-08-03", { original: true }).tasks.map((t) => t.ref)).toEqual(["MM_AM", "A", "B", "C", "D", "F", "MM_PM"]);
    expect(isOverflowLaneDay("2025-08-07")).toBe(true);
    expect(deskDay("2025-08-08").phase).toBe("term");
  });

  it("moves the reference sheet after the review when the boss runs three hours", () => {
    const d = deskDay("2025-07-20", { original: true });
    expect(d.tasks.find((t) => t.ref === "SHEET")?.startMin).toBe(780);
    expect(d.tasks.find((t) => t.ref === "OFF")?.startMin).toBe(840);
  });

  it("runs fast through the drawing tools, holds the contests on their dates, and cuts Block B to two hours at the end", () => {
    expect(deskDay("2025-07-01").tasks.find((t) => t.ref === "B")?.title).toContain("Drawing tools, a fast run: exercise sets 0 to 2");
    const fifth = deskDay("2025-07-05").tasks;
    expect(fifth.find((t) => t.ref === "SKETCH_OPEN")).toMatchObject({ startMin: 870, xp: 150 });
    expect(fifth.some((t) => t.ref === "C")).toBe(false);
    expect(deskDay("2025-07-26", { original: true }).tasks.some((t) => t.ref === "ATLAS_CUP")).toBe(true);
    expect(deskDay("2025-07-30", { original: true }).tasks.find((t) => t.ref === "B")).toMatchObject({ minutes: 120, xp: 20 });
  });

  it("adds up to the plan's July totals", () => {
    const totals = sprintTotals();
    expect(totals.course_lectures).toBe(34);
    expect(totals.practice_sets).toBe(11);
    expect(totals.survey_problems).toBe(56);
    expect(totals.applications).toBe(66);
    expect(totals.cold_emails).toBe(30);
    expect(totals.studio_messages).toBe(40);
    expect(totals.tools_sets).toBe(10);
    expect(totals.reference_sheets).toBe(4);
    expect(totals.map_studies).toBe(7 * 22);
  });

  it("names the studios to apply to, big names first", () => {
    const e = deskDay("2025-07-14", { original: true }).tasks.find((t) => t.ref === "E");
    expect(e?.substeps[0]).toBe("Apply: Grand Atlas House, Ostrich & Sons, The Survey Board, Longitude Press");
  });

  it("cuts a minimum day down to mental maths and Block A", () => {
    expect(deskDay("2025-07-11", { minimumDay: true }).tasks.map((t) => t.ref)).toEqual(["MM_AM", "A"]);
  });
});

describe("The Desk plan: the rest of it", () => {
  it("gives the warm-up days their one job each", () => {
    expect(deskDay("2025-06-27").tasks.map((t) => t.ref)).toEqual(["MM", "ACCOUNT"]);
    expect(deskDay("2025-06-30").tasks.map((t) => t.ref)).toEqual(["MM", "TERM_REG", "SKETCH_REG", "CUP_REG"]);
  });

  it("runs the term's week: the League before class and in a free hour, the pipeline on Tuesdays until a placement is signed", () => {
    const tue = deskDay("2025-08-19");
    expect(tue.phase).toBe("term");
    expect(tue.tasks.map((t) => [t.ref, t.goal, t.minutes])).toEqual([
      ["AM", "career.league", 45],
      ["LEAGUE", "career.league", 60],
      ["PM", "career.placement", 120],
    ]);
    expect(tue.tasks[2].effects).toEqual([
      { counter: "applications", amount: 6 },
      { counter: "cold_emails", amount: 5 },
    ]);
    expect(deskDay("2025-08-19", { placementSigned: true }).tasks.map((t) => t.ref)).toEqual(["AM", "LEAGUE"]);
  });

  it("has none of the sprint's retired work left once the reset is on: no field hour, reference sheet or copy studies", () => {
    for (let day = "2025-07-22"; day <= "2026-07-31"; day = addDays(day, 1)) {
      for (const t of deskDay(day).tasks) {
        expect(`${day} ${t.ref} ${t.title} ${t.details}`).not.toMatch(/field hour|reference sheet|copy studies|Drawing tools|Block [A-F]/i);
      }
    }
  });

  it("puts the contests on their dates", () => {
    expect(deskDay("2025-08-17").tasks.some((t) => t.ref === "MEASURE1")).toBe(true);
    expect(deskDay("2025-10-10").tasks.map((t) => t.ref)).toEqual(expect.arrayContaining(["PRINT", "MEASURE_FINAL"]));
  });

  it("puts the League at 21:00 and Skills at 22:00 on Mondays, each fed by its queue first", () => {
    const mon = deskDay("2025-09-08");
    expect(mon.tasks.map((t) => [t.ref, t.startMin, t.minutes, t.queue])).toEqual([
      ["AM", 420, 40, undefined],
      ["LEAGUE", 1260, 60, "LEAGUE"],
      ["PM", 1320, 60, "COURSE"],
    ]);
  });

  it("holds a rated round every Saturday and redoes it on Sunday, entering the rating", () => {
    expect(deskDay("2025-08-30").tasks.find((t) => t.ref === "ROUND")).toMatchObject({ startMin: 1205, minutes: 120 });
    const upsolve = deskDay("2025-08-31").tasks.find((t) => t.ref === "UPSOLVE");
    expect(upsolve?.effects).toEqual([{ goalKey: "career.league", fromValue: true }, { counter: "league_rating", fromValue: true }]);
    expect(deskDay("2025-08-31").tasks.some((t) => t.ref === "LEAGUE")).toBe(false);
  });

  it("publishes a sheet a month from August and watches for undated contests", () => {
    const first = deskDay("2025-09-01").tasks.map((t) => t.ref);
    expect(first).toEqual(expect.arrayContaining(["MONTHLY", "WATCH", "MEASURE2_DATE"]));
    expect(deskDay("2025-08-10").tasks.some((t) => t.ref === "SCAN")).toBe(true);
  });

  it("switches the winter to the fallback when nothing was signed", () => {
    expect(deskDay("2025-12-03", { placementSigned: true }).phase).toBe("placement");
    expect(deskDay("2025-12-03").phase).toBe("fallback");
  });

  it("has nothing before the plan starts", () => {
    expect(deskDay("2025-06-20").phase).toBe("none");
  });
});

describe("The sprint's lanes", () => {
  it("lists each block's orders in the plan's order, and which days have blocks", async () => {
    const { sprintLanes, isSprintLaneDay, deskKeep } = await import("@/lib/engine/desk");
    const lanes = sprintLanes();
    expect(lanes.A[0].orderDay).toBe("2025-07-01");
    expect(lanes.A[0].task.title).toContain("lectures 1 and 2");
    expect(lanes.A[1].task.title).toContain("lectures 3 and 4");
    expect(lanes.A.length).toBe(27);
    expect(lanes.F.length).toBe(27);
    expect(lanes.C.length).toBe(24); // the Sketch-Map Open (its prep and its round) and the Atlas Cup hold their own dates
    expect(isSprintLaneDay("2025-07-06")).toBe(false);
    expect(isSprintLaneDay("2025-07-07")).toBe(true);
    expect(deskKeep("MM_AM")).toBe("drop");
    expect(deskKeep("BOSS")).toBe("week");
    expect(deskKeep("ACCOUNT")).toBe("done");
  });
});
