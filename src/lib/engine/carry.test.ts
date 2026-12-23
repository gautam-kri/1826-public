import { describe, expect, it } from "vitest";

import {
  allDone,
  backlogFor,
  campaignSessionsToday,
  laneDay,
  laneRef,
  ledgerOf,
  carriedSince,
  onToday,
  onePerKey,
  owed,
  parseLaneRef,
  pickCatchUps,
  taskKey,
  type LaneOrder,
  type LedgerRow,
  type PastTask,
} from "@/lib/engine/carry";
import { addDays } from "@/lib/engine/dates";

const row = (day: string, source: string, ref: string, over: Partial<LedgerRow> = {}): LedgerRow => ({
  day,
  source,
  ref,
  done: false,
  dismissed: false,
  pinned: false,
  ...over,
});

/** Lane A in a week: an order a day, 1 to 6 July, then a Sunday. */
const orders: Array<LaneOrder<string>> = ["2025-07-01", "2025-07-02", "2025-07-03", "2025-07-04", "2025-07-05"].map((d, i) => ({
  orderDay: d,
  item: `lectures ${2 * i + 1} and ${2 * i + 2}`,
}));
const laneDaysFrom = (day: string) => orders.filter((o) => o.orderDay >= day).length;

describe("lane refs and the ledger", () => {
  it("round-trips a lane ref", () => {
    expect(parseLaneRef(laneRef("A", "2025-07-02"))).toEqual({ lane: "A", orderDay: "2025-07-02" });
    expect(parseLaneRef("MM_AM")).toBeNull();
  });

  it("knows what is done, dropped, moved later or pinned today", () => {
    const ledger = ledgerOf(
      [
        row("2025-07-01", "desk", "A@2025-07-01", { done: true }),
        row("2025-07-02", "manual", "x", { dismissed: true }),
        row("2025-07-09", "desk", "A@2025-07-02"),
        row("2025-07-03", "butler", "y", { pinned: true }),
      ],
      "2025-07-03",
    );
    expect(owed(ledger, taskKey("desk", "A@2025-07-01"))).toBe(false);
    expect(owed(ledger, taskKey("manual", "x"))).toBe(false);
    expect(owed(ledger, taskKey("desk", "A@2025-07-02"))).toBe(false);
    expect(owed(ledger, taskKey("butler", "y"))).toBe(false);
    expect(owed(ledger, taskKey("desk", "A@2025-07-03"))).toBe(true);
  });

  it("keeps what was ticked today as part of today, and says since when a task has waited", () => {
    const day = "2025-07-24";
    const ledger = ledgerOf(
      [
        row("2025-07-23", "desk", "R-LG-01"),
        row(day, "desk", "R-LG-01", { done: true }),
        row("2025-07-23", "desk", "R-MM-04", { done: true }),
        row(day, "desk", "R-HN-02", { done: true, pinned: true }),
        row("2025-07-21", "desk", "R-CO-L04"),
        row("2025-07-22", "desk", "R-CO-L04"),
      ],
      day,
    );
    // Ticked today: done, and still today's, so a queue hands out nothing in its place.
    expect(owed(ledger, taskKey("desk", "R-LG-01"))).toBe(false);
    expect(onToday(ledger, taskKey("desk", "R-LG-01"))).toBe(true);
    // Done yesterday, or put on today by hand: the queue passes over it.
    expect(onToday(ledger, taskKey("desk", "R-MM-04"))).toBe(false);
    expect(onToday(ledger, taskKey("desk", "R-HN-02"))).toBe(false);
    expect(carriedSince(ledger, taskKey("desk", "R-CO-L04"), day)).toBe("2025-07-21");
    expect(carriedSince(ledger, taskKey("desk", "R-HN-02"), day)).toBeNull();
    expect(carriedSince(ledger, taskKey("desk", "R-IQ-01"), day)).toBeNull();
  });
});

describe("laneDay", () => {
  it("never skips ahead: a missed order is next, and the rest slide", () => {
    // Lectures 3 and 4 (2 July) were missed; it is 3 July.
    const done = new Set(["2025-07-01"]);
    const d = laneDay({ orders, deadline: "2025-07-05", isLaneDay: true, laneDays: laneDaysFrom("2025-07-03"), isOwed: (o) => !done.has(o.orderDay), maxExtras: 0 });
    expect(d.block?.item).toBe("lectures 3 and 4");
    expect(d.behind).toBe(1);
    expect(d.extras).toEqual([]);
  });

  it("crams on a day without the lane's block, oldest first", () => {
    const done = new Set(["2025-07-01"]);
    const d = laneDay({ orders, deadline: "2025-07-06", isLaneDay: false, laneDays: 0, isOwed: (o) => !done.has(o.orderDay), maxExtras: 2 });
    expect(d.block).toBeNull();
    expect(d.extras.map((o) => o.item)).toEqual(["lectures 3 and 4", "lectures 5 and 6"]);
    expect(d.behind).toBe(4);
  });

  it("is on schedule when nothing is owed from before", () => {
    const done = new Set(["2025-07-01", "2025-07-02"]);
    const d = laneDay({ orders, deadline: "2025-07-05", isLaneDay: true, laneDays: laneDaysFrom("2025-07-03"), isOwed: (o) => !done.has(o.orderDay), maxExtras: 1 });
    expect(d.block?.item).toBe("lectures 5 and 6");
    expect(d.behind).toBe(0);
    expect(d.extras).toEqual([]);
  });
});

describe("pickCatchUps", () => {
  it("takes the oldest owed orders across the lanes, up to the day's limit", () => {
    const o = (orderDay: string) => ({ orderDay, item: orderDay });
    const picked = pickCatchUps(
      [
        { lane: "A", orders: [o("2025-07-02"), o("2025-07-03")] },
        { lane: "B", orders: [o("2025-07-01"), o("2025-07-02")] },
        { lane: "C", orders: [] },
      ],
      3,
    );
    expect(picked.map((p) => `${p.lane}@${p.order.orderDay}`)).toEqual(["B@2025-07-01", "A@2025-07-02", "B@2025-07-02"]);
    expect(pickCatchUps([{ lane: "A", orders: [o("2025-07-02")] }], 0)).toEqual([]);
  });

  it("puts the applications first when asked: their deadline is the tightest", () => {
    const o = (orderDay: string) => ({ orderDay, item: orderDay });
    const picked = pickCatchUps(
      [
        { lane: "A", orders: [o("2025-07-01")] },
        { lane: "E", orders: [o("2025-07-09"), o("2025-07-10")] },
      ],
      2,
      ["E"],
    );
    expect(picked.map((p) => `${p.lane}@${p.order.orderDay}`)).toEqual(["E@2025-07-09", "E@2025-07-10"]);
  });
});

describe("campaignSessionsToday", () => {
  it("offers the first session not done, one a day", () => {
    expect(campaignSessionsToday({ total: 10, doneBefore: new Set([0, 1]), mode: "steady", daysLeft: 3 })).toEqual([2]);
    expect(campaignSessionsToday({ total: 10, doneBefore: new Set([0, 2]), mode: "until_done", daysLeft: null })).toEqual([1]);
  });

  it("doubles up when a finish-by campaign falls behind, to a cap", () => {
    expect(campaignSessionsToday({ total: 10, doneBefore: new Set([0, 1, 2, 3]), mode: "finish", daysLeft: 3 })).toEqual([4, 5]);
    expect(campaignSessionsToday({ total: 20, doneBefore: new Set(), mode: "finish", daysLeft: 2 })).toEqual([0, 1, 2]);
    expect(campaignSessionsToday({ total: 3, doneBefore: new Set([0, 1, 2]), mode: "finish", daysLeft: 3 })).toEqual([]);
  });
});

describe("backlogFor", () => {
  const past = (key: string, day: string, keep: PastTask<string>["keep"], from: string | null = null): PastTask<string> => ({ key, day, from, keep, row: key });

  it("brings back what is owed, oldest first, once", () => {
    const ledger = ledgerOf([], "2025-07-05");
    const out = backlogFor(
      [past("manual:a", "2025-07-03", "done"), past("manual:a", "2025-07-04", "done", "2025-07-03"), past("desk:ACCOUNT", "2025-06-27", "done"), past("routine:r", "2025-07-04", "drop")],
      ledger,
      "2025-07-05",
    );
    expect(out.map((o) => [o.key, o.from])).toEqual([
      ["desk:ACCOUNT", "2025-06-27"],
      ["manual:a", "2025-07-03"],
    ]);
  });

  it("lets a week's task lapse, and skips what was done, dropped or moved", () => {
    const day = "2025-07-20";
    const ledger = ledgerOf([row("2025-07-10", "manual", "done", { done: true }), row("2025-07-22", "manual", "moved")], day);
    const out = backlogFor(
      [past("desk:PM", addDays(day, -7), "week"), past("desk:SAT", addDays(day, -3), "week"), past("manual:done", "2025-07-09", "done"), past("manual:moved", "2025-07-19", "done")],
      ledger,
      day,
    );
    expect(out.map((o) => o.key)).toEqual(["desk:SAT"]);
  });
});

describe("one list across days (the pre-season)", () => {
  const row = (day: string, ref: string, done = false, dismissed = false) => ({ day, source: "desk", ref, done, dismissed });

  it("keeps each piece of work once: ticked, else today's, else its latest", () => {
    const rows = [
      row("2025-06-28", "BOOKS", true),
      row("2025-06-28", "ACCOUNT"),
      row("2025-06-29", "ACCOUNT"),
      row("2025-06-28", "REWARDS"),
      row("2025-06-29", "REWARDS", true),
      row("2025-06-28", "TERM_REG"),
    ];
    const list = onePerKey(rows, "2025-06-29");
    expect(list.map((r) => `${r.ref}:${r.day}:${r.done}`)).toEqual([
      "BOOKS:2025-06-28:true",
      "ACCOUNT:2025-06-29:false",
      "REWARDS:2025-06-29:true",
      "TERM_REG:2025-06-28:false",
    ]);
    expect(allDone(list)).toBe(false);
  });

  it("leaves out work dropped for good or moved to a later day", () => {
    const rows = [row("2025-06-28", "A", false, true), row("2025-06-28", "B"), row("2025-07-03", "B"), row("2025-06-28", "C", true)];
    const list = onePerKey(rows, "2025-06-29");
    expect(list.map((r) => r.ref)).toEqual(["C"]);
    expect(allDone(list)).toBe(true);
    expect(allDone([])).toBe(false);
  });
});
