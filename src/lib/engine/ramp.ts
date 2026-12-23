import { PHASES } from "@/config/owner";
import { isoWeekday } from "@/lib/engine/classes";
import { addDays, type DayString } from "@/lib/engine/dates";
import type { DeskTask } from "@/lib/engine/desk";
import { chapterOf, LECTURES } from "@/lib/engine/course";
import { closesToday, huntKeep, HUNT_QUEUE, LEFT_OVER } from "@/lib/engine/hunt";
import { c, item, pad } from "@/lib/engine/item";
import { firstRound, LEAGUE_QUEUE, leagueKeep } from "@/lib/engine/league";

/**
 * The reset: two weeks into the sprint its twelve-hour days had stopped being
 * kept, so the work is rebuilt from small, daily, deep blocks, drawn from
 * queues that are each done in order and never skipped: what is not done today
 * is first in line tomorrow. It runs until the term's own work starts.
 *
 * Once the counting starts: four hours a day, two of map studies, one of the
 * Contour League, one of placement applications. Seven of the ten days to the
 * sprint's last are worked, so three are his to take whenever he likes, and a
 * task skipped one day takes the place of one the next, with the day still
 * four hours. Once the 28 hours are done, the rest of the month is free. After
 * it, five hours a day, the extra one the League. Pure.
 */

export const RAMP_FIRST: DayString = PHASES.resetFirst;
export const RAMP_LAST: DayString = PHASES.resetLast;
/** Four hours a day from here; the first day whose work counts toward the 28 hours. */
export const RAMP_COUNTED_FROM: DayString = PHASES.resetCountedFrom;
export const RAMP_DEADLINE: DayString = PHASES.sprintLast;
/** A full day's work before the deadline, and the seven of them it takes. */
export const FULL_DAY = 240;
export const WORK_TO_DEADLINE = 7 * FULL_DAY;

export function inRamp(day: DayString): boolean {
  return day >= RAMP_FIRST && day <= RAMP_LAST;
}

export interface RampState {
  /** Minutes of Desk plan work ticked from the first counted day to yesterday. */
  done: number;
}

export const RAMP_START: RampState = { done: 0 };

export interface RampBudget {
  /** The day's work, in minutes. */
  minutes: number;
  /** Each subject's share of a full day. */
  share: { maps: number; league: number; hunt: number };
  /** Minutes still to do before the deadline, as of this morning; null after it. */
  left: number | null;
  /** Days off still in hand, to the nearest half; below zero when the work no longer fits. Null after the deadline. */
  inHand: number | null;
  /** Days off already taken from here to the deadline (leave, or sick). */
  booked: number;
}

/** Two hours of map studies, one of the League, one of applications; after the deadline the League has two. */
const BEFORE_DEADLINE = { maps: 120, league: 60, hunt: 60 };
const AFTER_DEADLINE = { maps: 120, league: 120, hunt: 60 };

/**
 * A day of the reset written out in full (RAMP_DATED): nothing without a time
 * goes before `from`, the queues add only its `maps` minutes, and `label` is
 * its line on Today.
 */
export const RAMP_WHOLE_DAYS: Partial<Record<DayString, { from: number; maps: number; label: string }>> = {
  [PHASES.resetWholeDay]: { from: 14 * 60, maps: 60, label: "The field atlas is finished today; tomorrow the hunt starts" },
};

const minutesOf = (tasks: DeskTask[]) => tasks.reduce((n, t) => n + t.minutes, 0);

/**
 * How much work the day holds. Before the deadline: what is left of the 28
 * hours, at most four of them, less what is dated on a later day (the Map
 * Race's second round keeps its two hours). A day on leave is one of the
 * three off.
 */
export function rampBudget(day: DayString, state: RampState, onLeave: (d: DayString) => boolean = () => false): RampBudget {
  const whole = RAMP_WHOLE_DAYS[day];
  if (day < RAMP_COUNTED_FROM) return { minutes: whole?.maps ?? 0, share: { maps: whole?.maps ?? 0, league: 0, hunt: 0 }, left: null, inHand: null, booked: 0 };
  if (day > RAMP_DEADLINE) return { minutes: AFTER_DEADLINE.maps + AFTER_DEADLINE.league + AFTER_DEADLINE.hunt, share: AFTER_DEADLINE, left: null, inHand: null, booked: 0 };
  const left = Math.max(0, WORK_TO_DEADLINE - state.done);
  let days = 0;
  let booked = 0;
  let datedLater = 0;
  for (let d = day; d <= RAMP_DEADLINE; d = addDays(d, 1)) {
    if (onLeave(d)) {
      booked += 1;
      continue;
    }
    days += 1;
    if (d > day) datedLater += minutesOf(RAMP_DATED[d] ?? []);
  }
  return {
    minutes: Math.min(FULL_DAY, Math.max(0, left - datedLater)),
    share: BEFORE_DEADLINE,
    left,
    inHand: Math.round(((days * FULL_DAY - left) / FULL_DAY) * 2) / 2,
    booked,
  };
}

type Track = NonNullable<DeskTask["track"]>;

/** Map studies in the morning; after lunch applications, then the League, and the evening is free. */
export const TRACK_LAYOUT: Record<Track, { slot: NonNullable<DeskTask["slot"]>; priority: number }> = {
  maps: { slot: "morning", priority: 4.45 },
  hunt: { slot: "afternoon", priority: 4.35 },
  league: { slot: "afternoon", priority: 4.25 },
};

/** The hour of applications may run this much over, so what the written-out day left does not push the next session to another day. */
const HUNT_SLACK = 25;

/**
 * The day's work without a date, most important first: the next items of each
 * queue, by its share of the day. `open` says whether an item is still to do
 * (one ticked today still counts as today's, so laying the day out again adds
 * nothing). What is dated today takes its subject's time first.
 */
export function rampPicks(day: DayString, budget: RampBudget, dated: DeskTask[], open: (t: DeskTask) => boolean): DeskTask[] {
  const datedIn = (track: DeskTask["track"]) => minutesOf(dated.filter((t) => t.track === track));
  const next = (queue: readonly DeskTask[], n: number) => queue.filter(open).slice(0, Math.max(0, n));

  // Applications, while the hour lasts: what the written-out day left comes first.
  const hunt: DeskTask[] = [];
  if (budget.share.hunt > 0) {
    let used = datedIn("hunt");
    const queue = [...LEFT_OVER, ...HUNT_QUEUE].filter(open);
    for (const t of queue) {
      if (used + t.minutes > budget.share.hunt + HUNT_SLACK) break;
      hunt.push(t);
      used += t.minutes;
    }
    if (queue.length === 0 && used === 0) hunt.push(huntKeep());
  }

  // The League, an hour at a time; a rated round is that day's.
  const sessions = Math.floor((budget.share.league - datedIn("league")) / 60);
  const league = next(LEAGUE_QUEUE, sessions);
  if (league.length < sessions) league.push(leagueKeep());

  // Map studies: mental maths, then the course (a lecture and the last one's exercises), then two survey
  // problems aloud. A competition's prep takes half of it, a round all of it.
  const maps: DeskTask[] = [];
  const mapsLeft = budget.share.maps - datedIn("maps");
  if (mapsLeft >= 60) {
    maps.push(next(MATHS_QUEUE, 1)[0] ?? mentalMathsKeep(isoWeekday(day) === 7));
    maps.push(...next(COURSE_QUEUE, mapsLeft >= 90 ? 2 : 1));
    if (mapsLeft >= 90) maps.push(...next(SURVEY_QUEUE, 1));
  }

  const placed = (track: Track, tasks: DeskTask[]) => tasks.map((t) => ({ ...t, track, slot: TRACK_LAYOUT[track].slot }));
  const inOrder = [placed("hunt", hunt), placed("league", league), placed("maps", maps)];
  const full = budget.share.maps + budget.share.league + budget.share.hunt;
  if (budget.minutes >= full) return inOrder.flat();
  // The last of the 28 hours: what fits in what is left, each queue still in order.
  const picks: DeskTask[] = [];
  let used = minutesOf(dated);
  for (const tasks of inOrder) {
    for (const t of tasks) {
      if (used + t.minutes > budget.minutes) break;
      picks.push(t);
      used += t.minutes;
    }
  }
  return picks;
}

/** 240 is "4 h", 255 "4 h 15 min", 25 "25 min". */
function hours(minutes: number): string {
  if (minutes < 45) return `${minutes} min`;
  const rounded = Math.round(minutes / 15) * 15;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ");
}

/** Minutes of the day's Desk work by subject, told from the career goal each task serves. */
export interface RampWork {
  maps: number;
  league: number;
  hunt: number;
  /** The weekly review. */
  other: number;
}

export function rampWork(tasks: Array<{ goal: string | null; minutes: number }>): RampWork {
  const work: RampWork = { maps: 0, league: 0, hunt: 0, other: 0 };
  for (const t of tasks) {
    const track = t.goal === "career.studio" ? "maps" : t.goal === "career.league" ? "league" : t.goal === "career.placement" || t.goal === "career.portfolio" ? "hunt" : "other";
    work[track] += t.minutes;
  }
  return work;
}

/** The day's line on Today: the work on it by subject, and before the deadline what is left and the days off in hand. */
export function rampLine(day: DayString, budget: RampBudget, work: RampWork): string {
  const whole = RAMP_WHOLE_DAYS[day];
  if (whole) return whole.label;
  const total = work.maps + work.league + work.hunt + work.other;
  const parts = [work.maps ? `map studies ${hours(work.maps)}` : "", work.league ? `League ${hours(work.league)}` : "", work.hunt ? `applications ${hours(work.hunt)}` : ""].filter(Boolean);
  const today = total === 0 ? "A free day" : parts.length > 1 ? `${hours(total)} today: ${parts.join(", ")}` : `${hours(total)} today`;
  if (budget.left === null || budget.inHand === null) return today;
  if (budget.left === 0) return `${today} · the sprint's work is done`;
  const days = (n: number) => `${n} day${n === 1 ? "" : "s"} off`;
  const off =
    budget.inHand < 0
      ? "what does not fit runs into August"
      : [budget.inHand > 0 || budget.booked === 0 ? `${budget.inHand === 0 ? "no days off" : days(budget.inHand)} in hand` : "", budget.booked > 0 ? `${days(budget.booked)} booked` : ""].filter(Boolean).join(", ");
  return `${today} · ${hours(budget.left)} left before August, ${off}`;
}

// ---- The queues ---------------------------------------------------------------------------

// -- Map studies: mental maths, learnt rather than raced -------------------------------------

const MATHS_WHY =
  "Mental maths is learnt, not raced: tables, squares and tricks memorised once make every scale and bearing in the field faster. Warm up each session with five minutes on what you have learnt so far. The timed drill is the test, once a week, not the training.";

const MATHS_SESSIONS: Array<{ title: string; learn: string; test: string; timed?: boolean }> = [
  { title: "Squares 1 to 25", learn: "Write 1² to 25² once. Numbers ending in 5: 35² is 3 × 4 then 25, so 1225", test: "All 25 from memory, twice" },
  { title: "Tables 11 to 15", learn: "The teens trick: 13 × 14 is (13 + 4) × 10 + 3 × 4 = 182", test: "Thirty random products, timed" },
  { title: "Tables 16 to 20", learn: "The same trick: 17 × 18 = (17 + 8) × 10 + 7 × 8 = 306", test: "Thirty random products, timed" },
  { title: "Multiplying by 5, 25 and 125", learn: "×5 is ×10 then halve; ×25 is ×100 then quarter; ×125 is ×1000 then eighth", test: "Twenty mixed, five seconds each" },
  { title: "Squares 26 to 50", learn: "Near 50: (50 − k)² = 2500 − 100k + k², so 47² = 2209", test: "All 25 from memory" },
  { title: "Two digits by two digits", learn: "Left to right, carrying as you go: 23 × 41 is 8, then 14, then 3, so 943", test: "Ten in your head, timed" },
  { title: "Near a round number", learn: "97 × 96: take one's distance from the other, 93, then multiply the distances, 12: 9312", test: "Ten mixed, ten seconds each" },
  { title: "Difference of squares", learn: "47 × 53 = 50² − 3² = 2491. Find the middle first", test: "Ten pairs, timed" },
  { title: "Scales: metres to millimetres", learn: "At 1 to 25,000 four centimetres are a kilometre. Learn the same line for 1 to 10,000 and 1 to 50,000", test: "Twenty conversions, both directions" },
  { title: "Fractions as decimals", learn: "1/2 to 1/20 by heart: 1/7 = 0.142857, 1/8 = 0.125, 1/16 = 0.0625", test: "Twenty mixed, from memory" },
  { title: "Percentages and gradients", learn: "x% of y is y% of x. One in eight is 12.5% is about seven degrees", test: "Ten, timed" },
  { title: "Adding left to right", learn: "The big parts first: 467 + 385 = 767 + 85 = 852", test: "Twenty sums, timed" },
  { title: "Division without a calculator", learn: "÷5 is ×2 ÷10; ÷25 is ×4 ÷100. Estimate the digit, then correct it", test: "Ten, timed" },
  { title: "Squares 51 to 100", learn: "(50 + k)² = 2500 + 100k + k²; (100 − k)² = 10000 − 200k + k²", test: "All 50, from memory" },
  { title: "Bearings and back bearings", learn: "Add 180 below 180, take it away above. Magnetic to true: say which way before you add", test: "Twenty bearings, aloud" },
  { title: "Estimating to within 2%", learn: "Round both numbers, then correct. √2 = 1.414, √3 = 1.732", test: "Ten estimates, checked" },
  { title: "Sines of the easy angles", learn: "0, 30, 45, 60, 90, and the small ones: sin 6° is about a tenth", test: "Ten slopes to heights" },
  { title: "Pacing and time", learn: "Your own count for a hundred metres; an hour for five kilometres and ten minutes for each hundred metres up", test: "Ten walks, estimated" },
  { title: "Review and the first test", learn: "Everything so far", test: "Three timed drills: enter the best", timed: true },
  { title: "Areas from squares", learn: "Whole squares, then halves; a square kilometre is a hundred hectares", test: "Ten areas, timed" },
  { title: "Averages and spread", learn: "Average the differences from a guess, then add the guess back", test: "Ten sets of five readings" },
  { title: "Square roots by estimate", learn: "The nearest square, then one correction: √50 is about 7 + 1/14 = 7.07", test: "Ten, within 0.01" },
  { title: "Speed on your weakest operation", learn: "From your test, find the slowest of + − × ÷", test: "Twenty minutes on that alone" },
  { title: "Review and the second test", learn: "Everything so far", test: "Three timed drills: enter the best", timed: true },
];

const BEST_DRILL = { kind: "score" as const, target: { label: "Best drill", unit: "score" } };

const MATHS_QUEUE: DeskTask[] = MATHS_SESSIONS.map((s, i) =>
  item(
    `R-MM-${pad(i + 1)}`,
    "career.studio",
    30,
    `Mental maths ${i + 1} of ${MATHS_SESSIONS.length}: ${s.title}`,
    MATHS_WHY,
    [...(i === 0 ? [] : ["Warm-up: 5 minutes on what you have learnt"]), `Learn: ${s.learn}`, "Drill: aloud, in order, then shuffled", `Test: ${s.test}`],
    s.timed ? [{ counter: "drill_best", fromValue: true }] : [],
    s.timed ? BEST_DRILL : {},
  ),
);

/** When the course is done: a daily half hour of drills; Sundays a test. */
export function mentalMathsKeep(sunday: boolean): DeskTask {
  return item(
    "MMD",
    "career.studio",
    30,
    sunday ? "Mental maths: drills, then the weekly timed test" : "Mental maths: 20 minutes of drills, 10 of your slowest operation",
    MATHS_WHY,
    sunday ? ["20 minutes of drills on what you have learnt", "Three timed drills", "Enter the best"] : ["20 minutes of drills on what you have learnt", "10 minutes on your slowest operation"],
    sunday ? [{ counter: "drill_best", fromValue: true }] : [],
    sunday ? BEST_DRILL : {},
  );
}

// -- Map studies: the course, a lecture and then its exercises -----------------------------------

const COURSE_WHERE = "The Mathematics of Maps is a made-up course: 34 lectures, 11 exercise sheets and a book in 11 chapters.";

const COURSE_QUEUE: DeskTask[] = [
  item(
    "R-CO-P02",
    "career.studio",
    30,
    "The Mathematics of Maps: four exercises from chapter 1 (lectures 1 and 2 are done)",
    `Scale, distance and the shape of the Earth. Ten minutes each on paper before you look.\n\n${COURSE_WHERE}`,
    ["Four exercises from the end of chapter 1, on paper", "Check each against the answers", "Error log: what you tried, the idea you missed"],
    [c("problems", 4)],
  ),
  ...Array.from({ length: LECTURES.length - 2 }, (_, k) => k + 3).flatMap((n) => [
    item(
      `R-CO-L${pad(n)}`,
      "career.studio",
      35,
      `The Mathematics of Maps, lecture ${n}: ${LECTURES[n - 1]}`,
      `With notes on paper: definitions, the examples worked, anything you would need to explain aloud. Its exercises come next.\n\n${COURSE_WHERE}`,
      [`Lecture ${n}, pausing to write`, "Five lines: what the lecture was for"],
      [c("course_lectures")],
    ),
    item(
      `R-CO-P${pad(n)}`,
      "career.studio",
      30,
      `The Mathematics of Maps, lecture ${n}: three exercises from chapter ${chapterOf(n)}`,
      `On what lecture ${n} covered. Ten minutes each before you look.\n\n${COURSE_WHERE}`,
      [`Three exercises from chapter ${chapterOf(n)}, on paper`, "Check each against the answers", "Error log: what you tried, the idea you missed"],
      [c("problems", 3)],
    ),
  ]),
];

// -- Map studies: survey problems, aloud -----------------------------------------------------------

/** The book's 56 problems, two a session, in order. */
const SURVEY_QUEUE: DeskTask[] = Array.from({ length: 28 }, (_, k) => {
  const first = k * 2 + 1;
  return item(
    `R-IQ-${pad(k + 1)}`,
    "career.studio",
    25,
    `Survey problems ${k + 1}: numbers ${first} and ${first + 1}, aloud`,
    "Fifty-Six Survey Problems (an invented book), in order. Speak as if someone were across the table: what you assume, a small case, a number, whether that number is sane.",
    [`Problem ${first}: ten minutes, speaking, before you look`, `Problem ${first + 1}: the same`, "Error log: what you tried, the idea you missed"],
    [c("survey_problems", 2), c("problems", 2)],
  );
});

export const RAMP_QUEUES = { MATHS: MATHS_QUEUE, COURSE: COURSE_QUEUE, SURVEY: SURVEY_QUEUE, LEAGUE: LEAGUE_QUEUE, HUNT: HUNT_QUEUE } as const;

// ---- What is dated in the reset -----------------------------------------------------------------

const review = (title: string, steps: string[], minutes = 15): DeskTask =>
  item("REVIEW", "career", minutes, title, "Count evidence; do not judge whether you are a new person. The plan changes by small steps only.", steps, [], { slot: "afternoon" });

const WEEKLY = ["Read the week's ticks and hours on the Rank tab", "What the app cannot see: slips, who replied, how each hour felt", "One change for next week, a small one"];

const race = (ref: string, minutes: number, title: string, details: string, steps: string[]): DeskTask => item(ref, "career.studio", minutes, title, details, steps, [], { track: "maps" });
const RACE = "The Long Weekend Map Race, a made-up contest: rounds on 27 and 29 July.";

/** By day: competitions, deadlines and reviews. `track` says whose time a task takes; the rest are on top. */
export const RAMP_DATED: Record<DayString, DeskTask[]> = {
  "2025-07-21": [
    item("SHEET_LIST", "career.placement", 10, "The field atlas: list the ten sheets that go in", "One line each: the place, the scale, what it is for.", ["Ten lines", "Cut the weakest two if in doubt"], [], { startMin: 14 * 60 }),
    item("SCANS", "career.portfolio", 40, "The field atlas: scan every sheet, then name the files", "Scan at the size they were drawn. A folder per sheet, the drafts in with the finished ones.", ["Scan the ten sheets", "Name and number them", "Upload, open the page, every sheet loads"], [c("field_atlas_shipped")], { startMin: 14 * 60 + 10 }),
    item("CAPTIONS", "career.portfolio", 25, "Portfolio, version 1: ten captions and the order they go in", "A caption says what the map lets you do, in one line.", ["Ten captions", "The order: best, second best, then the rest", "Send it to two people to read"], [c("portfolio_v1")], { startMin: 14 * 60 + 50 }),
    item("FIRST_EIGHT", "career.placement", 80, "Send the atlas to eight studios", "Ten minutes each: open the posting, attach the atlas, two sentences on why them. Whatever is not sent tonight waits for the hunt's own queue.", ["The first four", "The second four", "Log each one"], [{ counter: "applications", fromValue: true }], { startMin: 18 * 60, kind: "score", target: { label: "Applications sent", unit: "sent" } }),
    item("BRIEF", "career.placement", 15, "Write the hunt's one-page brief", "What you want, what you can show, and which studios are first. Tomorrow's session works from it.", ["What you want, in one sentence", "Three pieces to show", "The first five studios"], [], { startMin: 19 * 60 + 20 }),
  ],
  "2025-07-22": [race("RACE_PREP", 60, "Map Race prep: reading a strange map fast", RACE, ["30 minutes: five maps, one minute each, say the shape of the land", "30 minutes: a route between two points, by eye and then measured"]), closesToday()],
  "2025-07-23": [race("RACE_PREP", 60, "Map Race prep: scales, and a timed set", RACE, ["30 minutes: scale conversions, aloud", "30 minutes: a timed set of past-style questions"])],
  "2025-07-27": [
    race("RACE1", 120, "The Long Weekend Map Race, round 1", "It is the day's map studies. Check the start time the evening before.", ["Quiet room, water, phone away", "Compete", "Note what you could not do"]),
    review("Weekly review: your evidence", WEEKLY),
  ],
  "2025-07-28": [race("RACE_PREP", 60, "Map Race prep: a timed mock", "Round 2 is tomorrow.", ["30 minutes: what round 1 showed you", "30 minutes: a timed mock"])],
  "2025-07-29": [race("RACE2", 120, "The Long Weekend Map Race, round 2", "It is the day's map studies. Check the start time the evening before.", ["Compete", "Note what you could not do"])],
  "2025-07-31": [
    review("The end-of-sprint review, and August's hours", ["The month on the Rank tab: what was kept, what was not", "Five hours a day from tomorrow is the plan. Say yes, more, or less", "The term starts on the 8th: put the class times in Settings", "One thing that worked, to keep"], 30),
  ],
  "2025-08-03": [review("Weekly review: your evidence", WEEKLY)],
  "2025-08-07": [firstRound()],
};
