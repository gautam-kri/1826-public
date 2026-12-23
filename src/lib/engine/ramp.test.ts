import { describe, expect, it } from "vitest";

import { LEAGUE_QUEUE, LEAGUE_WEEKS, leagueHour, sheetUrl } from "@/lib/engine/league";
import { addDays } from "@/lib/engine/dates";
import { deskDay, deskKeep, type DeskTask } from "@/lib/engine/desk";
import { RAMP_DATED, RAMP_QUEUES, RAMP_START, rampBudget, rampLine, rampPicks, rampWork, RAMP_COUNTED_FROM, WORK_TO_DEADLINE, RAMP_DEADLINE } from "@/lib/engine/ramp";
import { HUNT_QUEUE, LEFT_OVER, POSTINGS } from "@/lib/engine/hunt";

const minutes = (tasks: DeskTask[]) => tasks.reduce((n, t) => n + t.minutes, 0);
const text = (t: { title: string; details: string; substeps: string[] }) => [t.title, t.details, ...t.substeps].join(" ");

/** The days from 22 July, worked in full or skipped: what each held. */
function run(to: string, opts: { skip?: string[]; leave?: string[]; leftOver?: boolean } = {}) {
  const done = new Set(opts.leftOver ? [] : LEFT_OVER.map((t) => t.ref));
  const onLeave = (d: string) => (opts.leave ?? []).includes(d);
  let worked = 0;
  const days: Array<{ day: string; refs: string[]; minutes: number; line: string }> = [];
  for (let day = RAMP_COUNTED_FROM; day <= to; day = addDays(day, 1)) {
    if (onLeave(day)) continue;
    const dated = deskDay(day).tasks;
    const budget = rampBudget(day, { done: worked }, onLeave);
    const picks = rampPicks(day, budget, dated, (t) => !done.has(t.ref));
    const all = [...dated, ...picks];
    days.push({ day, refs: all.map((t) => t.ref), minutes: minutes(all), line: rampLine(day, budget, rampWork(all)) });
    if (opts.skip?.includes(day)) continue;
    for (const t of picks) done.add(t.ref);
    worked += minutes(all);
  }
  return days;
}

describe("the reset's hours (counted from 22 July)", () => {
  it("keeps the 21st as it is written out: its own tasks and an hour of map studies", () => {
    expect(rampBudget("2025-07-21", RAMP_START)).toMatchObject({ minutes: 60, share: { maps: 60, league: 0, hunt: 0 }, left: null });
    const picks = rampPicks("2025-07-21", rampBudget("2025-07-21", RAMP_START), deskDay("2025-07-21").tasks, () => true);
    expect(picks.map((t) => t.ref)).toEqual(["R-MM-01", "R-CO-P02"]);
  });

  it("gives four hours before August and three days off in hand, five hours after", () => {
    expect(rampBudget("2025-07-22", RAMP_START)).toEqual({ minutes: 240, share: { maps: 120, league: 60, hunt: 60 }, left: 1680, inHand: 3, booked: 0 });
    expect(rampBudget("2025-08-02", { done: 0 })).toEqual({ minutes: 300, share: { maps: 120, league: 120, hunt: 60 }, left: null, inHand: null, booked: 0 });
  });

  it("holds 28 hours of work in the days that are left, whichever three he takes off", () => {
    const worked = run(RAMP_DEADLINE).reduce((n, d) => n + d.minutes, 0);
    expect(worked).toBeGreaterThan(WORK_TO_DEADLINE - 60);
    expect(worked).toBeLessThanOrEqual(WORK_TO_DEADLINE + 15);
    const off = run(RAMP_DEADLINE, { leave: ["2025-07-25", "2025-07-26", "2025-07-30"] });
    expect(off).toHaveLength(7);
    expect(off.reduce((n, d) => n + d.minutes, 0)).toBeGreaterThan(WORK_TO_DEADLINE - 60);
    expect(off.every((d) => d.minutes <= 255)).toBe(true);
  });

  it("counts a day off as one of the three, booked or simply not worked", () => {
    const onLeave = (d: string) => d === "2025-07-24";
    expect(rampBudget("2025-07-23", { done: 240 }, onLeave)).toMatchObject({ left: 1440, inHand: 2, booked: 1 });
    // The 23rd not worked at all: the 24th begins with two days in hand, and nothing is lost.
    expect(rampBudget("2025-07-24", { done: 240 })).toMatchObject({ minutes: 240, left: 1440, inHand: 2 });
    // Four days gone: the day still holds four hours, not more.
    expect(rampBudget("2025-07-27", { done: 240 })).toMatchObject({ minutes: 240, inHand: -1 });
  });

  it("is free once the 28 hours are done, but keeps the Map Race's second round its time", () => {
    expect(rampBudget("2025-07-30", { done: WORK_TO_DEADLINE })).toMatchObject({ minutes: 0, left: 0 });
    // 220 minutes left on the 28th: 150 of them are the round on the 29th and the review on the 31st.
    expect(rampBudget("2025-07-28", { done: WORK_TO_DEADLINE - 220 }).minutes).toBe(70);
  });

  it("says it in one line", () => {
    const line = (day: string, done: number, onLeave?: (d: string) => boolean) => rampLine(day, rampBudget(day, { done }, onLeave), { maps: 120, league: 60, hunt: 60, other: 0 });
    expect(line("2025-07-22", 0)).toBe("4 h today: map studies 2 h, League 1 h, applications 1 h · 28 h left before August, 3 days off in hand");
    expect(line("2025-07-23", 240, (d) => d === "2025-07-24")).toContain("24 h left before August, 2 days off in hand, 1 day off booked");
    expect(line("2025-07-27", 240)).toContain("what does not fit runs into August");
    expect(line("2025-08-02", 0)).toBe("4 h today: map studies 2 h, League 1 h, applications 1 h");
    expect(rampLine("2025-07-30", rampBudget("2025-07-30", { done: 1680 }), { maps: 0, league: 0, hunt: 0, other: 0 })).toBe("A free day · the sprint's work is done");
  });
});

describe("the reset's work", () => {
  it("starts on the 22nd with the portfolio page, the posting that closes and the first League session", () => {
    const [first, second] = run("2025-07-23");
    expect(first).toMatchObject({ minutes: 240, refs: ["RACE_PREP", "CLOSES", "R-HN-01", "R-LG-01", "R-MM-01", "R-CO-P02"] });
    expect(second.refs).toEqual(["RACE_PREP", "R-HN-02", "R-LG-02", "R-MM-02", "R-CO-L03"]);
  });

  it("puts first what the written-out day left undone", () => {
    const [first] = run("2025-07-22", { leftOver: true });
    expect(first.refs).toEqual(expect.arrayContaining(["BRIEF@2025-07-21", "SCANS@2025-07-21", "R-HN-01"]));
    expect(first.minutes).toBe(265);
  });

  it("brings back a skipped day's work first, and the day stays at four hours", () => {
    const days = run("2025-07-25", { skip: ["2025-07-23"] });
    expect(days[2].refs).toEqual(["R-HN-02", "R-LG-02", "R-MM-02", "R-CO-L03", "R-CO-P03", "R-IQ-01"]);
    expect(days[2].minutes).toBe(240);
    expect(days[3].refs).toContain("R-HN-03");
  });

  it("adds nothing when a day is laid out again after a tick", () => {
    const budget = rampBudget("2025-07-24", { done: 480 });
    const before = rampPicks("2025-07-24", budget, [], () => true).map((t) => t.ref);
    // An item ticked today still counts as open for today (onToday): the same list.
    expect(rampPicks("2025-07-24", budget, [], () => true).map((t) => t.ref)).toEqual(before);
    expect(minutes(rampPicks("2025-07-24", budget, [], () => true))).toBeLessThanOrEqual(245);
  });

  it("gives a contest its subject's time, a round all of it", () => {
    const days = run("2025-07-29", { leave: ["2025-07-24", "2025-07-25"] });
    const round = days.find((d) => d.day === "2025-07-27")!;
    expect(round.refs.filter((r) => r.startsWith("R-MM") || r.startsWith("R-CO") || r.startsWith("R-IQ"))).toEqual([]);
    expect(round.refs).toEqual(expect.arrayContaining(["RACE1", "REVIEW"]));
    // The first rated round is that day's League.
    const seventh = rampPicks("2025-08-07", rampBudget("2025-08-07", RAMP_START), deskDay("2025-08-07").tasks, () => true);
    expect(seventh.some((t) => t.track === "league")).toBe(false);
  });

  it("runs the queues dry into daily work, two sessions of the League a day in August", () => {
    const none = rampPicks("2025-08-05", rampBudget("2025-08-05", RAMP_START), [], (t) => !t.ref.startsWith("R-"));
    expect(none.map((t) => t.ref)).toEqual(expect.arrayContaining(["BRIEF@2025-07-21"]));
    const dry = rampPicks("2025-08-05", rampBudget("2025-08-05", RAMP_START), [], () => false).map((t) => t.ref);
    expect(dry).toEqual(["HUNT", "LEAGUE_FILL", "MMD"]);
    const full = rampPicks("2025-08-05", rampBudget("2025-08-05", RAMP_START), [], () => true).map((t) => t.ref);
    expect(full.filter((r) => r.startsWith("R-LG"))).toHaveLength(2);
  });

  it("has queues of unique refs, in order, starting where he is", () => {
    const all = Object.values(RAMP_QUEUES).flat();
    expect(new Set(all.map((t) => t.ref)).size).toBe(all.length);
    expect(all.every((t) => t.ref.startsWith("R-") && t.minutes > 0)).toBe(true);
    expect(RAMP_QUEUES.COURSE[0].title).toContain("chapter 1");
    expect(RAMP_QUEUES.COURSE[1].title).toBe("The Mathematics of Maps, lecture 3: the shape of the Earth");
    expect(RAMP_QUEUES.MATHS[0].title).toBe("Mental maths 1 of 24: Squares 1 to 25");
    expect(RAMP_QUEUES.SURVEY[27].title).toBe("Survey problems 28: numbers 55 and 56, aloud");
  });

  it("lays only what is dated on the reset's days", () => {
    expect(deskDay("2025-07-14").phase).toBe("ramp");
    expect(deskDay("2025-07-14").tasks).toEqual([]);
    // The one day written out in full; what is not done that night is dropped.
    expect(deskDay("2025-07-21").tasks.map((t) => [t.ref, t.startMin, t.minutes])).toEqual([
      ["SHEET_LIST", 840, 10],
      ["SCANS", 850, 40],
      ["CAPTIONS", 890, 25],
      ["FIRST_EIGHT", 1080, 80],
      ["BRIEF", 1160, 15],
    ]);
    expect(["CLOSES", "SHEET_LIST", "SCANS", "CAPTIONS", "FIRST_EIGHT", "BRIEF", "STOPLOSS", "R-HN-04", "R-MM-04"].map(deskKeep)).toEqual(Array(9).fill("drop"));
    expect(deskDay("2025-07-27").tasks.map((t) => [t.ref, t.track])).toEqual([
      ["RACE1", "maps"],
      ["REVIEW", undefined],
    ]);
    expect(deskDay("2025-08-04").tasks).toEqual([]);
    expect(deskDay("2025-08-08").phase).toBe("term");
    expect(deskDay("2025-07-13").phase).toBe("sprint");
    expect(Object.keys(RAMP_DATED).every((d) => d >= "2025-07-21" && d <= "2025-08-07")).toBe(true);
  });
});

describe("the Contour League", () => {
  it("has eighteen sessions and a topic a week, every sheet a link", () => {
    expect(LEAGUE_QUEUE).toHaveLength(18);
    expect(sheetUrl("211C1")).toBe("https://contour-league.example/sheet/211/C1");
    expect(LEAGUE_QUEUE[0].details).toContain("https://contour-league.example/sheet/101/A");
    expect(LEAGUE_QUEUE.every((t) => t.minutes === 60 && t.goal === "career.league")).toBe(true);
    const from = LEAGUE_WEEKS.map((w) => w.from);
    expect([...from].sort()).toEqual(from);
    expect(leagueHour("2025-09-10", 1260).title).toBe("Contour League: paths and costs, 1");
    expect(leagueHour("2025-11-05", null)).toMatchObject({ title: "Contour League: mixed sheets at 1500 to 1700, timed", slot: "any" });
  });
});

describe("the placement hunt", () => {
  it("applies to twenty studios, five a session, the one that closes first in the first", () => {
    const firms = POSTINGS.flat();
    expect(firms).toHaveLength(20);
    expect(new Set(firms.map((f) => f.firm)).size).toBe(20);
    expect(firms.every((f) => /^https:\/\/[a-z-]+\.example\//.test(f.url))).toBe(true);
    expect(HUNT_QUEUE.map((t) => t.ref)).toEqual(Array.from({ length: 10 }, (_, i) => `R-HN-${String(i + 1).padStart(2, "0")}`));
    expect(HUNT_QUEUE[3].title).toContain("closes on 31 July");
    expect(HUNT_QUEUE[3].details).toContain("Meridian & Quay");
  });

  it("keeps the hunt out of the other queues: no applications in map studies or the League", () => {
    expect([...RAMP_QUEUES.MATHS, ...RAMP_QUEUES.COURSE, ...RAMP_QUEUES.SURVEY, ...RAMP_QUEUES.LEAGUE].some((t) => /appl(y|ication)|posting|portfolio/i.test(text(t)))).toBe(false);
  });
});
