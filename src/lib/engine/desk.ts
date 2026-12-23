import { PHASES } from "@/config/owner";
import type { DaySlot, TaskKind } from "@/lib/db/types";
import { isoWeekday } from "@/lib/engine/classes";
import { daysBetween, type DayString } from "@/lib/engine/dates";
import type { Effect } from "@/lib/engine/goals";
import type { Keep } from "@/lib/engine/carry";
import type { Busy } from "@/lib/engine/plan";
import { chapterOf } from "@/lib/engine/course";
import { OPEN_LIST, STUDIO_LETTER } from "@/lib/engine/hunt";
import { leagueBeforeClass, leagueHour, upsolve, weeklyRound } from "@/lib/engine/league";
import { RAMP_DATED, RAMP_FIRST, RAMP_LAST } from "@/lib/engine/ramp";

/**
 * The Desk plan, as the daily checklist: the career part of the demo person's
 * five years. A warm-up of a few days, a sprint of one month in six blocks a
 * day with a boss fight on Sundays, an overflow week for the days off, the
 * term's week, and what follows it, written out day by day, with the XP of
 * each task and what it adds to the career meters. Nothing here is generated:
 * it is the plan, made tickable.
 *
 * Everything named is invented: the course, the books, the league, the
 * contests and the studios. The dates come from config/owner.ts where a phase
 * begins or ends, and are written here where they are single days.
 */

export interface TaskTarget {
  label: string;
  unit?: string;
  /** Done only at or under this (calories). */
  max?: number;
  /** Done only at or over this (a boss fight's pass mark). */
  min?: number;
}

export interface DeskTask {
  /** Unique within the day; the checklist row's ref is desk:<day>:<ref>. */
  ref: string;
  title: string;
  startMin: number | null;
  slot?: DaySlot;
  minutes: number;
  xp: number;
  details: string;
  substeps: string[];
  /** The career goal it serves (life_goals.key). */
  goal: "career" | "career.portfolio" | "career.placement" | "career.studio" | "career.league";
  effects: Effect[];
  kind?: TaskKind;
  target?: TaskTarget;
  /** The reset: whose share of the day a dated task takes (a competition is the day's map studies). */
  track?: "maps" | "league" | "hunt";
  /**
   * A term slot fed by one of the reset's queues: while anything in it is
   * still to do, the next of it goes here, and this task only after.
   */
  queue?: "LEAGUE" | "COURSE";
}

export type DeskPhase = "none" | "warmup" | "sprint" | "ramp" | "term" | "placement" | "fallback" | "later";

export interface DeskDay {
  phase: DeskPhase;
  /** A short line for the top of the day: "July · Block day". */
  label: string;
  tasks: DeskTask[];
  /** Breaks and meals that belong to this kind of day. */
  busy: Busy[];
  wakeMin?: number;
  sleepMin?: number;
}

const hm = (h: number, m = 0) => h * 60 + m;
const c = (counter: string, amount = 1): Effect => ({ counter, amount });

/** The sprint's month, "2025-07", and one of its days. */
const SPRINT_MONTH = PHASES.sprintFirst.slice(0, 7);
const sprintDay = (dom: number): DayString => `${SPRINT_MONTH}-${String(dom).padStart(2, "0")}`;

// ---- Shared text -----------------------------------------------------------------

const DRILL_STEPS = ["Two minutes of warm-up: squares, then tables", "Three timed drills, two minutes each", "Enter the best of the three below"];

const ALOUD = "Solve every problem speaking: what you assume, a small case, a number, whether the number is sane. Ten minutes each at most, then read the solution and log it in the error log.";

const STUDIO_MESSAGE = "A message to someone who works at a studio: no request in the first one, two short questions about how they draw, and thanks either way.";

const APPLY_LOG = "Log each one: date, studio, role, link, version sent, status, follow-up date. Nothing posted yet? Note it and take the next name.";

function mentalMaths(ref: string, startMin: number, xp: number, title: string, extra: string[] = []): DeskTask {
  return {
    ref,
    title,
    startMin,
    minutes: 20,
    xp,
    details: "Targets for the timed drill: 40 by the end of the third week, 50 by the end of the term. Scales, bearings and distances all come down to this.",
    substeps: [...DRILL_STEPS, ...extra],
    goal: "career.studio",
    effects: [{ counter: "drill_best", fromValue: true }],
    kind: "score",
    target: { label: "Best run", unit: "score" },
  };
}

/** An evening one-off: the shape most dated tasks have. */
function evening(ref: string, title: string, minutes: number, xp: number, details: string, substeps: string[], goal: DeskTask["goal"], effects: Effect[] = []): DeskTask {
  return { ref, title, startMin: null, slot: "evening", minutes, xp, details, substeps, goal, effects };
}

// ---- The sprint: the blocks ----------------------------------------------------------

interface BlockSpec {
  title: string;
  steps: string[];
  details?: string;
  effects?: Effect[];
  /** This day's length and XP when they differ from the block's (Block B is 2 h on 28 to 31 July). */
  minutes?: number;
  xp?: number;
  /**
   * A competition held in the block's slot on its own date: its own task with
   * this ref, not one of the lane's orders, so it never slides to another day.
   */
  ref?: string;
}

// -- Block A: the course, then the casebook

function lectures(a: number, sheet?: number): BlockSpec {
  const b = a + 1;
  const chapters = [...new Set([chapterOf(a), chapterOf(b)])];
  const chapterText = chapters.length === 1 ? `chapter ${chapters[0]}` : `chapters ${chapters.join(" and ")}`;
  return {
    title: `The Mathematics of Maps, lectures ${a} and ${b}${sheet ? ` + exercise sheet ${sheet}` : ` + 10 exercises from ${chapterText}`}`,
    details: "Three hours: the two lectures with notes (about 70 minutes), then exercises on paper (about 110). Try every one properly before you look; a wrong attempt teaches more than a read solution.",
    steps: [
      `Lecture ${a}, with notes`,
      `Lecture ${b}, with notes`,
      sheet ? `Exercise sheet ${sheet}: the odd-numbered problems (save the even ones for Sunday's boss fight)` : `Ten exercises from the end of ${chapterText}, about ten minutes each`,
      "Error log: the source, what you tried, the idea you missed",
    ],
    effects: [c("course_lectures", 2), c("problems", sheet ? 5 : 10), ...(sheet ? [c("practice_sets")] : [])],
  };
}

function casebook(section: string, name: string, survey?: [number, number]): BlockSpec {
  const steps = [`Casebook ${section} (${name}): read with a pencil, solve every case before its solution`];
  if (survey) steps.push(`Survey problems ${survey[0]} to ${survey[1]}: ten minutes each before you look`);
  const n = survey ? survey[1] - survey[0] + 1 : 0;
  return {
    title: `The Chartmaker's Casebook ${section}, ${name}${survey ? ` + survey problems ${survey[0]} to ${survey[1]}` : ""}`,
    details: "Two invented books: The Chartmaker's Casebook, and Fifty-Six Survey Problems. Try each problem before reading its solution.",
    steps: [...steps, "Error log: anything you missed"],
    effects: [c(section.startsWith("5") ? "casebook_ch5" : "casebook_ch4"), ...(survey ? [c("survey_problems", n), c("problems", n)] : [])],
  };
}

// -- Block B: drawing tools, then the two projects

function toolsRun(from: number, to: number, extra?: string): BlockSpec {
  const sets = from === to ? `exercise set ${from}` : `exercise sets ${from} to ${to}`;
  return {
    title: `Drawing tools, a fast run: ${sets}${extra ? ` + ${extra}` : ""}`,
    details: "You already know most of this, so do the sets straight away and read the manual only where you get stuck. This block is for drawing; Block D, later, is for finishing and handing in.",
    steps: [`Draw every sheet in ${sets}`, "Stuck for 20 minutes? The manual, never a finished sheet", ...(extra ? [`Then: ${extra}`] : []), "Finished early? Start the next set"],
  };
}

const PROJECT_1 = `Project 1: the footpath survey (7 to 12 July).

- One path, five kilometres, walked and measured three times: by pacing, by tape, and from the old map.
- What comes out: the finished sheet, the three sets of readings, and a table of where they disagree and by how much.
- The line for the portfolio: "Surveyed a 5 km footpath three ways and reconciled the readings to within 4 metres."`;

const PROJECT_2 = `Project 2: the hill model (14 to 26 July, finished on the 31st).

- Order: heights on a grid; contours by hand; the same hill in card, layer by layer; the shaded sheet drawn from the model.
- What comes out: the model, four photographs, and an 800-word note including what failed.
- The line for the portfolio: "Built a card relief model from my own survey and drew the shaded sheet from it."`;

function project(n: 1 | 2, step: string): BlockSpec {
  return {
    title: `Project ${n}: ${step}`,
    details: n === 1 ? PROJECT_1 : PROJECT_2,
    steps: [`Today: ${step}`, "Put it away finished: files named, readings copied", "Note what you checked twice"],
  };
}

const reliefModel: BlockSpec = {
  minutes: 120,
  xp: 20,
  title: "The relief table: a small model anyone can take apart",
  details: "One valley in card, each contour a loose layer, so a visitor can build the hill themselves. Reuse the hill model's jig.",
  steps: ["Cut the layers", "Number them on the back", "Hand it to someone and watch, saying nothing"],
};

// -- Block C: problems, aloud

const quickCases = (level: "easy" | "medium"): BlockSpec => ({
  title: `Twelve quick map puzzles (${level})`,
  details: ALOUD,
  steps: [`Twelve ${level} puzzles, each solved aloud`, "Ten minutes each, then the solution", "Log every miss"],
  effects: [c("problems", 12)],
});

const casebook2 = (part: number): BlockSpec => ({
  title: `The Chartmaker's Casebook chapter 2, part ${part} of 6`,
  details: ALOUD,
  steps: [`Chapter 2, part ${part} of 6: every case aloud before its solution`, "Log every miss"],
  effects: [c("casebook_ch2"), c("problems", 10)],
});

const timedTen: BlockSpec = {
  title: "10 timed interview questions, aloud",
  details: ALOUD,
  steps: ["Ten questions, ten minutes each, aloud", "Log every miss"],
  effects: [c("problems", 10)],
};

const cameraFive: BlockSpec = {
  title: "5 questions on camera, then 30 minutes of the route game",
  details: `${ALOUD}\n\nThe route game: two people, one map, each gives the other a journey to describe without pointing.`,
  steps: ["Record yourself: five interview questions, aloud", "Estimate five heights from contours alone, then check", "30 minutes of the route game"],
  effects: [c("problems", 5)],
};

// -- Block D: finishing, then copy studies

const finishSets = (from: number, to: number): BlockSpec => {
  const sets = from === to ? `set ${from}` : `sets ${from} to ${to}`;
  return {
    title: `Drawing tools ${sets}: finish and hand in what Block B drew`,
    steps: [`Any sheet in ${sets} Block B did not finish: finish it`, "Check each against the marking list", "Hand in every one"],
    effects: [c("tools_sets", to - from + 1)],
  };
};

const studies: BlockSpec = {
  title: "Copy studies: 7 small maps, keep the ones that work",
  details: "Seven old maps, a few minutes each, copied by eye at postcard size. You are looking for the one decision that makes each of them easy to read.",
  steps: ["Seven studies", "Write the one decision under each", "Pin up the best"],
  effects: [c("map_studies", 7)],
};

// -- Block E: the outside world

function applications(names: string[], letters: number, messages: number): BlockSpec {
  const parts = [`${names.length} applications`];
  if (letters) parts.push(`${letters} letters to studios`);
  if (messages) parts.push(`${messages} messages`);
  return {
    title: parts.join(" + "),
    details: [APPLY_LOG, letters ? STUDIO_LETTER : "", messages ? STUDIO_MESSAGE : ""].filter(Boolean).join("\n\n"),
    steps: [
      `Apply: ${names.join(", ")}`,
      ...(letters ? [`${letters} letters to studios of 5 to 50 people`] : []),
      ...(messages ? [`${messages} messages to people one to three years into a studio you like`] : []),
      "Log every one",
    ],
    effects: [c("applications", names.length), ...(letters ? [c("cold_emails", letters)] : []), ...(messages ? [c("studio_messages", messages)] : [])],
  };
}

const SMALL = "a small studio from the open list";

/** Block E's applications, day by day: the big names first. */
const APPLY: Record<number, string[]> = {
  14: ["Grand Atlas House", "Ostrich & Sons", "The Survey Board", "Longitude Press"],
  15: ["Kestrel Maps", "Four Winds Charts", "Papyrus Lane", "Tall Ship Atlas"],
  16: ["Rivermouth Survey", "Amber Compass", "Stone & Ink", "The Globe Room"],
  17: ["Harbour Office", "Milestone Maps", "Red Pencil Studio", "Larkfield Survey"],
  18: ["Outer Isles Charts", "Theodolite & Daughters", "Plumb Line", "Yellow Barn Maps"],
  19: ["Saltmarsh Press", "Copper Plate Co.", "Lantern Street", "North Gate Survey"],
  21: ["Wren & Marlow", SMALL, SMALL, SMALL],
  23: ["Finch Hill Atlas", "Old Mill Maps", "Tidewater", "Spire & Steeple"],
  24: ["Ledger Lane", "Hazel Survey", "Juniper Charts", "The Royal Globe (the long shot)"],
  25: ["Moorland Press", "Bridge End Maps", "Candle Wharf", "Thistle & Oak"],
};

const outreach = (day: number): BlockSpec => {
  const names = APPLY[day] ?? [SMALL, SMALL, SMALL, SMALL];
  if (day === 31) {
    const spec = applications(names, 3, 0);
    return { ...spec, title: `${spec.title}; portfolio, version 2`, steps: [...spec.steps, "Portfolio, version 2, from what the reviewers said"] };
  }
  return applications(names, day >= 21 ? 3 : 0, 2);
};

const TARGET_LIST: BlockSpec = {
  title: "20 studios to the target list; 2 messages; 30 minutes of applications",
  details: `${APPLY_LOG}\n\n${STUDIO_MESSAGE}`,
  steps: ["20 studios onto the target list: date, studio, role, link", "2 messages", "30 minutes: apply to the strongest on the list, and log each"],
  effects: [c("studio_messages", 2)],
};

// -- Dated work in a block's slot

/** Dated (its own ref): prep for tomorrow's round is worth nothing after it, so it never slides with lane C. */
const SKETCH_PREP: BlockSpec = {
  ref: "SKETCH_PREP",
  xp: 20,
  title: "Sketch-Map Open prep: drawing a place from memory",
  details: "The Sketch-Map Open (invented) is tomorrow: 75 short questions, each answered with a drawing.",
  steps: ["1 hour: three places from memory, then compared with the map", "1 hour: twelve medium puzzles, aloud", "Check the start time and the rules"],
  effects: [c("problems", 8)],
};

const SKETCH_OPEN: BlockSpec = {
  ref: "SKETCH_OPEN",
  xp: 150,
  title: "The Sketch-Map Open: 75 questions, answered in drawings",
  details: "If you go through to the second round, its work replaces Block D that week.",
  steps: ["Quiet room, water, phone away", "Compete", "Note the questions you could not do; they go in the error log"],
};

const ATLAS_CUP: BlockSpec = {
  ref: "ATLAS_CUP",
  xp: 150,
  title: "The Student Atlas Cup: round 1 (if eligible)",
  details: "An invented contest. The final is on 15 August. Tick only if you competed.",
  steps: ["Check the start time", "Compete", "Log the misses"],
};

// -- The field hour, 17:45 to 18:45, Monday to Saturday (Sundays have the week's reference sheet)

const field = (title: string, ...steps: string[]): BlockSpec => ({
  title,
  details: "What a studio will ask you to do on your first day. Do it outside where you can, and say aloud what you are doing, as you would to a colleague.",
  steps,
});

type Orders = [BlockSpec, BlockSpec, BlockSpec, BlockSpec, BlockSpec, BlockSpec];

/** The sprint's orders, day of month to blocks A to E and the field hour F (Sundays are boss fights). */
const SPRINT: Record<number, Orders> = {
  1: [lectures(1), toolsRun(0, 2), quickCases("easy"), finishSets(0, 2), { title: "The desk itself: a clear surface, the tracker, the first week pinned up", steps: ["Clear the desk", "Pin up the week", "Check that today's list here is right"] }, field("Kit: what is in the bag, and why", "Lay out the kit; leave out what you will not carry", "Five studios, and the skills their postings name", "Circle the ones that come up more than once: the field hours cover them")],
  2: [lectures(3, 1), toolsRun(3, 5), quickCases("easy"), finishSets(3, 5), { title: "The website, a first tidy", steps: ["Take out everything older than a year", "One line that says what you do", "One way to write to you"], effects: [{ goalKey: "main.presence.site.rebuild", units: 1 }] }, field("Pacing: your own count for a hundred metres", "Walk a measured hundred metres ten times", "Average it; note the spread", "Use it on a path you know")],
  3: [lectures(5, 2), toolsRun(6, 8), quickCases("easy"), finishSets(6, 8), { title: "The portfolio's skeleton: six slots and their order", steps: ["Choose the page size", "Six slots, best first", "One line under each"] }, field("The compass: bearings there and back", "Ten bearings, and the ten back bearings", "Magnetic to true, said aloud", "Close a triangle and measure the gap")],
  4: [lectures(7), toolsRun(9, 9, "the footpath survey's plan"), SKETCH_PREP, finishSets(9, 9), { title: "Ask about two paid drawing jobs", steps: ["Two small jobs on the community board", "A price, a date and one example for each"] }, field("Levelling: a line up a small hill", "Set up, read, move, read", "Book the readings as you go", "Run it back and compare")],
  5: [lectures(9, 3), { title: "Spreadsheets for surveyors: the short course, to the end", steps: ["Every lesson and exercise", "Your own levelling readings as the last exercise"] }, SKETCH_OPEN, { title: "Copy studies: how to make one", steps: ["Watch one being done", "Make one", "Write down what a study must show"] }, { title: "One teaching profile: map reading for walkers", steps: ["One profile, complete, with a rate"] }, field("Contours by hand from spot heights", "Twenty heights on a sheet", "Whole lines first, then between them", "Compare with the printed map")],
  7: [lectures(11, 4), project(1, "the route, and the first walk by pacing"), casebook2(1), studies, TARGET_LIST, field("Cross-sections from a map", "One hill, two sections", "Check one of them on the ground")],
  8: [lectures(13), project(1, "the second walk, by tape"), casebook2(2), studies, TARGET_LIST, field("Line of sight: can they see each other?", "Two points on a map; decide", "Go and look", "What did the map not say?")],
  9: [lectures(15, 5), project(1, "readings side by side; where they disagree"), casebook2(3), studies, TARGET_LIST, field("Water: follow a stream to its edge", "Draw the basin from the map", "Walk part of the divide")],
  10: [lectures(17, 6), project(1, "spreading the error; the corrected line"), casebook2(4), studies, TARGET_LIST, field("Buildings: a street front, measured", "Twelve measurements, no more", "Draw it to scale the same hour")],
  11: [lectures(19), project(1, "the finished sheet, first proof"), casebook2(5), studies, TARGET_LIST, field("A tidal shore at two hours", "The line at high water", "The line at low water", "What to print?")],
  12: [lectures(21, 7), { title: "Project 1: finish the sheet and publish it, readings and all", details: PROJECT_1, steps: ["The finished sheet", "The three sets of readings beside it", "Publish, and tell three people"], effects: [c("project1_shipped"), { goalKey: "main.presence.site.posts", units: 1 }] }, casebook2(6), studies, { title: "Portfolio, version 1, to two reviewers; apply to two dream studios", details: APPLY_LOG, steps: ["Send version 1 to two people who will be honest", "Apply to Meridian & Quay", "Apply to the Coastal Office"], effects: [c("applications", 2), c("portfolio_v1")] }, field("Mixed: one question from each hour so far", "Five minutes each, aloud", "Ten minutes on the weakest")],
  14: [lectures(23, 8), project(2, "heights on a grid, from your own survey"), timedTen, studies, outreach(14), field("Asking people: three questions about one street", "Three people, the same three questions", "Write what they said, not what you heard")],
  15: [lectures(25), project(2, "contours by hand from the grid"), timedTen, studies, outreach(15), field("Lettering: twelve names on one sheet", "Rivers along the water", "Hills in the open", "Nothing upside down")],
  16: [lectures(27, 9), project(2, "the jig, and the first three layers"), timedTen, studies, outreach(16), field("Colour: one map in two inks", "Choose what each ink means", "Print it, look from across the room")],
  17: [lectures(29, 10), project(2, "the middle layers"), timedTen, studies, outreach(17), field("Symbols: draw six nobody has to look up", "Six symbols at 4 mm", "Ask someone what each one is")],
  18: [lectures(31), project(2, "the summit, and the base"), timedTen, studies, outreach(18), field("Shading a hill from the north-west", "Three slopes, one light", "Why north-west? Say it aloud")],
  19: [lectures(33, 11), project(2, "photographs, in low light"), { ...timedTen, title: "10 timed questions aloud; then this month's Blind Contour puzzle", steps: [...timedTen.steps, "This month's Blind Contour puzzle"] }, studies, outreach(19), field("Mixed, and the skills circled on the first day", "One question each, aloud", "Which would you still avoid?")],
  21: [casebook("4.1", "scales and conversions", [1, 8]), project(2, "the shaded sheet, drawn from the model"), { title: "Read one studio's style guide; 5 questions aloud", details: ALOUD, steps: ["The whole guide, with a pencil", "Five questions aloud"], effects: [c("problems", 5)] }, studies, outreach(21), field("Proofing: find the ten mistakes", "Someone else's sheet, ten minutes", "Your own, the same way")],
  22: [casebook("4.2", "grids", [9, 16]), project(2, "the shaded sheet, second try"), cameraFive, studies, outreach(22), field("Paper: folds, grain and rain", "Fold one map three ways", "Wet it; which survives?")],
  23: [casebook("4.3", "bearings", [17, 24]), project(2, "side by side: model, sheet, hill"), cameraFive, studies, outreach(23), field("The index: a hundred names, no doubles", "Grid references for thirty", "Cross-check five")],
  24: [casebook("4.4", "heights", [25, 32]), project(2, "the 800-word note, first draft"), cameraFive, studies, outreach(24), field("A route for someone who cannot climb", "Every step and kerb on one kilometre", "The route, and why")],
  25: [casebook("4.5", "areas", [33, 40]), project(2, "check every height again"), cameraFive, studies, outreach(25), field("Night: a map to be read by torch", "Which colours vanish?", "Redraw one corner")],
  26: [casebook("4.6", "error", [41, 48]), project(2, "the note, with the photographs in it"), ATLAS_CUP, studies, outreach(26), field("Mixed: five first-day questions", "Five minutes each, aloud")],
  28: [casebook("5.1", "routes", [49, 56]), reliefModel, cameraFive, studies, outreach(28), field("Checking a crew: whose readings are off?", "Three sets of readings, one bad", "Find it, and say so kindly")],
  29: [casebook("5.2", "networks"), reliefModel, cameraFive, studies, outreach(29), field("How sure? Putting an error on a map", "One honest sentence for a legend")],
  30: [casebook("5.3", "choosing what to leave out"), { minutes: 120, xp: 20, title: "The monthly sheet: write its rules, set up the log", details: "One small map published every month from August, by rules written down first: one place, one page, two inks, nothing copied.", steps: ["Write the four rules on the first page", "Set up the log: date, place, hours, what went wrong", "Choose August's place"] }, cameraFive, studies, outreach(30), field("Planning a survey: people, days, weather", "One valley, four people, three days", "What if it rains?")],
  31: [
    { title: "Redo every problem in the error log", steps: ["Every logged problem, again, without notes", "Anything still missed goes back in, dated"] },
    { minutes: 120, xp: 20, title: "Project 2: finish the note and publish the hill", details: PROJECT_2, steps: ["Finish the 800-word note", "The model, the sheet and the photographs, together", "Publish, and tell three people"], effects: [c("project2_shipped"), { goalKey: "main.presence.site.posts", units: 1 }] },
    { title: "Watch two of the recordings; three fixes", steps: ["Watch both recordings", "Write down three fixes and practise them"] },
    studies,
    outreach(31),
    field("Two stories from the field, and why each studio", "Something that went wrong, and what you did", "Something you are proud of", "A 'why you' for each of five studios"),
  ],
};

const BLOCKS: Array<{ ref: string; label: string; start: number; minutes: number; xp: number; goal: DeskTask["goal"] }> = [
  { ref: "A", label: "Block A", start: hm(7, 20), minutes: 180, xp: 30, goal: "career.studio" },
  { ref: "B", label: "Block B", start: hm(10, 40), minutes: 180, xp: 30, goal: "career.portfolio" },
  { ref: "C", label: "Block C", start: hm(14, 30), minutes: 120, xp: 20, goal: "career.studio" },
  { ref: "D", label: "Block D", start: hm(16, 45), minutes: 60, xp: 10, goal: "career.portfolio" },
  { ref: "F", label: "Field hour", start: hm(17, 45), minutes: 60, xp: 10, goal: "career.placement" },
  // An hour after the field hour, so exercise and a shower fit between them.
  { ref: "E", label: "Block E", start: hm(19, 45), minutes: 75, xp: 15, goal: "career.placement" },
];

/** The orders' column for each block (the field hour is the sixth column, F). */
const COLUMN: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, E: 4, F: 5 };

const BLOCK_WHAT: Record<string, string> = { A: "Theory", B: "Making", C: "Problems", D: "Finishing", E: "Outreach", F: "Outside" };

const SPRINT_BUSY: Busy[] = [
  { startMin: hm(10, 20), endMin: hm(10, 40), label: "Break: walk" },
  { startMin: hm(13, 40), endMin: hm(14, 30), label: "Lunch; a 20-minute nap is allowed", soft: true },
  { startMin: hm(16, 30), endMin: hm(16, 45), label: "Break" },
  // After the evening's maths, so exercise gets its full time before Block E.
  { startMin: hm(21, 20), endMin: hm(21, 45), label: "Dinner", soft: true },
];

function blockTasks(orders: Orders): DeskTask[] {
  return BLOCKS.map((b) => {
    const spec = orders[COLUMN[b.ref]];
    const minutes = spec.minutes ?? b.minutes;
    return {
      ref: spec.ref ?? b.ref,
      title: spec.ref ? spec.title : `${b.label} · ${BLOCK_WHAT[b.ref]}: ${spec.title}`,
      startMin: b.start,
      minutes,
      xp: spec.xp ?? b.xp,
      details: [`${b.label}, ${minutes / 60} h. A block scores only if you did the full time on the assigned material.`, spec.details ?? ""].filter(Boolean).join("\n\n"),
      substeps: spec.steps,
      goal: b.goal,
      effects: spec.effects ?? [],
    };
  });
}

// ---- The sprint's Sundays: boss fights ---------------------------------------------------

interface Boss {
  name: string;
  format: string;
  minutes: number;
  pass: { label: string; unit: string; min: number };
  effects?: Effect[];
}

const BOSSES: Record<number, Boss> = {
  6: { name: "Scale and bearings", format: "25 unseen problems (the even ones you saved from exercise sheets 1 to 3), 2 hours, closed book.", minutes: 120, pass: { label: "Problems right", unit: "of 25", min: 18 }, effects: [c("problems", 25)] },
  13: { name: "The course's midterm", format: "A past midterm, timed as printed, closed book.", minutes: 120, pass: { label: "Your score", unit: "%", min: 70 } },
  20: { name: "The course's final", format: "A past final, 3 hours, closed book. The pass also needs the timed drill at 40.", minutes: 180, pass: { label: "Your score", unit: "%", min: 65 } },
  27: { name: "Mock interview", format: "Record 60 minutes: six random casebook cases aloud, plus one route described without pointing.", minutes: 60, pass: { label: "Cleanly explained", unit: "of 6", min: 4 }, effects: [c("mocks"), c("problems", 6)] },
};

/** The four reference sheets, one each Sunday. */
const SHEETS: Record<number, { n: number; topic: string }> = {
  6: { n: 1, topic: "kit, pacing and the compass" },
  13: { n: 2, topic: "heights, sections and water" },
  20: { n: 3, topic: "people, lettering and colour" },
  27: { n: 4, topic: "proofs, paper and the index" },
};

function referenceSheet(n: number, topic: string, startMin: number | null): DeskTask {
  return {
    ref: "SHEET",
    title: `Field hour: reference sheet ${n} of ${Object.keys(SHEETS).length}, ${topic}`,
    startMin,
    slot: startMin === null ? "any" : undefined,
    minutes: 60,
    xp: 10,
    details: "One page, from your own notes of this week's field hours: what you would want in your pocket on a first day.",
    substeps: ["Your notes from the week", "One page, front only", "Say it aloud once"],
    goal: "career.placement",
    effects: [c("reference_sheets")],
  };
}

/** Every Sunday, beside the weekly review: is there a contest worth entering? */
function contestScan(startMin: number | null): DeskTask {
  return {
    ref: "SCAN",
    title: "Contest scan: 0 or 1 picked, registered",
    startMin,
    slot: startMin === null ? "afternoon" : undefined,
    minutes: 15,
    xp: 10,
    details: `Look through the month's drawing and map contests. Enter an extra one only if all four hold:

1. It tests something the plan already teaches.
2. People who hire map-makers would recognise its name.
3. It is online, or reachable without missing an exam or a scheduled contest.
4. It needs at most 6 hours of preparation.

At most one extra contest a month. Tell Butler its date to put it on the day.`,
    substeps: ["The month's contests", "Pick 0 or 1 that passes all four rules; register; tell Butler the date"],
    goal: "career.studio",
    effects: [],
  };
}

/** A boss fight and its pass mark: the exam, then the score that says whether it was beaten. */
function bossTasks(boss: Boss, startMin: number): [DeskTask, DeskTask] {
  return [
    {
      ref: "BOSS",
      title: `BOSS: ${boss.name}`,
      startMin,
      minutes: boss.minutes,
      xp: 40,
      details: `${boss.format} Pass mark: ${boss.pass.min} ${boss.pass.unit}.`,
      substeps: ["Phone in another room", boss.format, "Mark it honestly against the solutions"],
      goal: "career.studio",
      effects: boss.effects ?? [],
    },
    {
      ref: "BOSS_PASS",
      title: `Boss passed: ${boss.pass.min} ${boss.pass.unit} or better`,
      startMin: startMin + boss.minutes,
      minutes: 0,
      xp: 60,
      details: "Enter your mark. It counts as passed at the pass mark or above.",
      substeps: [],
      goal: "career.studio",
      effects: [],
      kind: "score",
      target: { label: boss.pass.label, unit: boss.pass.unit, min: boss.pass.min },
    },
  ];
}

/**
 * The first Sunday: in place of a boss fight it catches up the blocks the
 * first two days lost to a power cut. No boss, no afternoon off; the planner
 * fills it with what is owed.
 */
export const CATCH_UP_SUNDAYS = new Set([sprintDay(6)]);

/**
 * A sprint Sunday. Under the work cap the boss and the week's reference sheet
 * are not tied to the Sunday: they wait in lanes A and F for the lectures and
 * field hours they test, so the Sunday keeps only its drill, the review, the
 * scan and the afternoon off.
 */
function sundayTasks(day: number, capped = false, catchUp = false): DeskTask[] {
  const boss = capped || catchUp ? undefined : BOSSES[day];
  const tasks: DeskTask[] = [mentalMaths("MM", hm(9), 10, "Mental maths: three timed drills")];
  if (boss) tasks.push(...bossTasks(boss, hm(9, 30)));
  // The reference sheet fills the gap before the review; when the boss runs three hours it comes after it.
  const sheet = capped ? undefined : SHEETS[day];
  const sheetAt = boss && hm(9, 30) + boss.minutes > hm(11, 30) ? hm(13) : hm(11, 30);
  if (sheet) tasks.push(referenceSheet(sheet.n, sheet.topic, sheetAt));
  tasks.push(
    {
      ref: "REVIEW",
      title: "Weekly review and setup",
      startMin: hm(12, 30),
      minutes: 15,
      xp: 25,
      details: "Meters, XP, the error log, next week's list. Then the contest scan, and off until Monday.",
      substeps: ["Look at the meters on the Goals tab", "Re-attempt error-log problems from seven days ago", "Glance at next week's list"],
      goal: "career",
      effects: [],
    },
    contestScan(hm(12, 45)),
  );
  if (!catchUp) {
    tasks.push({
      ref: "OFF",
      title: "The afternoon, actually taken off",
      startMin: sheetAt === hm(13) ? hm(14) : hm(13),
      minutes: 0,
      xp: 15,
      details: "Rest is part of the plan. Tick it tonight if you really took it off.",
      substeps: [],
      goal: "career",
      effects: [],
    });
  }
  return tasks;
}

// ---- The warm-up: one short list before the sprint ------------------------------------

/** Before the first day of the warm-up's own list, one evening of setting up. */
const SET_UP_DAY: DayString = "2025-06-27";

const WARM_UP: Record<string, DeskTask[]> = {
  "2025-06-27": [evening("ACCOUNT", "Make a Contour League account and read its rules once", 15, 10, "The first rated round is weeks away. Tonight is only the account.", ["Sign up", "Read the rules"], "career.portfolio")],
  "2025-06-28": [evening("BOOKS", "Get the casebook and the survey problems", 15, 10, "The Chartmaker's Casebook and Fifty-Six Survey Problems, both invented, both essential.", ["The casebook", "The survey problems"], "career.studio")],
  "2025-06-29": [evening("REWARDS", "Check the reward next to each Desk rank", 15, 10, "Eight ranks, from Visitor to Master of Maps, each with a reward on the Rank tab. Change any you would not work for.", ["Open the Rank tab", "Rewrite any that do not pull you"], "career")],
  "2025-06-30": [
    evening("TERM_REG", "Register for the term, and look over July", 15, 10, "Pick the courses while there are places. Tomorrow the sprint starts at 06:30.", ["Register", "Alarm for 06:30", "Look over tomorrow's list once"], "career"),
    evening("SKETCH_REG", "Register for the Sketch-Map Open (closes 4 July)", 10, 10, "Round 1 is on 5 July: 75 short questions answered in drawings.", ["Read who can enter", "Register"], "career.studio"),
    evening("CUP_REG", "The Student Atlas Cup: check eligibility, register if open", 10, 10, "Round 1 is on 26 July; the final on 15 August.", ["Check eligibility", "Register if open"], "career.studio"),
  ],
};

// ---- The term's week ------------------------------------------------------------------------

/** Tuesdays and Thursdays: the applications (in the overflow week too, in Block E's slot). */
function pipelineTask(startMin: number): DeskTask {
  return {
    ref: "PM",
    title: "Pipeline: 6 applications + 5 letters + follow-ups",
    startMin,
    minutes: 120,
    xp: 30,
    details: `What was posted this week beats everything older: the open list is ${OPEN_LIST}. Log each one.\n\n${STUDIO_LETTER}`,
    substeps: ["6 applications, the newest first", "5 studios, one true sentence each about a map of theirs", "Follow up anything five working days old", "Log every one"],
    goal: "career.placement",
    effects: [c("applications", 6), c("cold_emails", 5)],
  };
}

/** The Skills track, an hour at 22:00. */
function skillFor(day: DayString): { title: string; steps: string[]; done: string } {
  if (day < "2025-09-01") {
    return { title: "the casebook's last chapters, and lettering", steps: ["Whatever is left of casebook chapters 4 and 5", "One line of lettering, ten times"], done: "Casebook chapters 2, 4 and 5 worked by the end of August." };
  }
  if (day <= "2025-10-10") {
    return { title: "printing: inks, plates and paper", steps: ["The next chapter of the print book", "One proof pulled, and what was wrong with it"], done: "1 September to 10 October. Done when you can explain plates, registration, overprint and paper grain aloud in five minutes." };
  }
  if (day <= "2025-10-31") {
    return { title: "maps from photographs", steps: ["Two photographs of one valley, lined up", "The next section of the handbook"], done: "Done when you can say how far off your own line is." };
  }
  return { title: "mixed problems", steps: ["An hour of mixed interview problems, aloud"], done: "November: exams come first." };
}

/** Dated Saturday mornings in the term. */
const SATURDAYS: Record<string, { title: string; details: string; steps: string[] }> = {
  "2025-08-23": { title: "the relief table: finish it and set it up", details: "Somewhere people will touch it.", steps: ["The last layers", "Set it up", "Watch three people use it"] },
  "2025-09-20": { title: "Neighbourhood atlas, step 1: the place and the people", details: "Eight maps of one neighbourhood, drawn with the people who live in it. The rules are the monthly sheet's.", steps: ["Choose the streets", "Ten people to ask", "Three questions for all of them"] },
  "2025-09-27": { title: "Neighbourhood atlas, step 2: drawing it honestly", details: "What they said, where they said it. Nothing added because the page looked empty.", steps: ["Eight drafts", "Take each one back to the person it came from"] },
  "2025-10-04": { title: "Neighbourhood atlas, step 3: against the official map", details: "Where do the two disagree, and who is right?", steps: ["Both maps side by side", "Write up the differences"] },
};

/**
 * The term's week. The League every day (an hour, first whatever is left of
 * its eighteen sessions, then the week's topic), a rated round on Saturday and
 * the morning after it on Sunday; map studies in the mornings, the Skills hour
 * and on Saturday; applications on Tuesday and Thursday until a placement is
 * signed.
 */
function termTasks(day: DayString, weekday: number, signed: boolean): DeskTask[] {
  const november = day >= "2025-11-01";
  const tasks: DeskTask[] = [];
  const oddDay = weekday === 1 || weekday === 3 || weekday === 5;

  if (oddDay) {
    tasks.push({
      ...mentalMaths("AM", hm(7), 20, "Mental maths + 4 timed interview questions aloud", ["Four timed interview questions, aloud"]),
      minutes: 40,
      effects: [{ counter: "drill_best", fromValue: true }, c("problems", 4)],
    });
  } else if (weekday === 2 || weekday === 4) {
    tasks.push(leagueBeforeClass(hm(7)));
  }

  // Mon/Wed/Fri 21:00, Tue/Thu any free class slot, Saturday 14:00; on Sunday it is the round's redoing.
  if (weekday !== 7) {
    const at = oddDay ? hm(21) : weekday === 6 ? hm(14) : null;
    tasks.push({ ...leagueHour(day, at), queue: "LEAGUE" });
  }

  if (oddDay && !(november && weekday === 5)) {
    const skill = skillFor(day);
    tasks.push({
      ref: "PM",
      title: `Skills track: ${skill.title}`,
      startMin: hm(22),
      minutes: 60,
      xp: 15,
      details: skill.done,
      substeps: skill.steps,
      goal: "career.studio",
      effects: [],
      // The course first: what the reset's weeks did not reach.
      queue: "COURSE",
    });
  }

  if (!signed && (weekday === 2 || weekday === 4)) {
    tasks.push(
      november
        ? {
            ref: "PM",
            title: "Follow-ups, and the 3-hour routine for any interview invite",
            startMin: hm(21),
            minutes: 120,
            xp: 30,
            details: "Reply within two hours to any interview request. For each invite: 90 minutes of the kind of problem they ask, your pieces aloud, 30 minutes with the studio's maps, three questions to ask them.",
            substeps: ["Follow-ups", "Prepare for any invite with the routine above"],
            goal: "career.placement",
            effects: [],
          }
        : pipelineTask(hm(21)),
    );
  }

  if (weekday === 6) {
    const dated = SATURDAYS[day];
    const firstSaturday = Number(day.slice(8, 10)) <= 7;
    if (firstSaturday) {
      tasks.push({
        ref: "PUZZLE",
        title: "This month's Blind Contour puzzle",
        startMin: hm(9),
        minutes: 60,
        xp: 20,
        details: "An invented monthly puzzle that lists its solvers by name. Solving one is worth a bonus: tick the achievement's task when you send in a correct answer.",
        substeps: ["Read it", "Work it for an hour", "Send it in if you have it"],
        goal: "career.studio",
        effects: [],
      });
    }
    tasks.push({
      ref: "SAT",
      title: dated ? `Saturday: ${dated.title}` : "Saturday: contest prep",
      startMin: hm(10),
      minutes: firstSaturday ? 150 : 210,
      xp: 60,
      details: dated?.details ?? "The next contest on the calendar, or the one extra the scan picked this month. Past rounds, timed.",
      substeps: dated?.steps ?? ["Pick the next contest on the calendar", "A past round, timed", "Review every miss"],
      goal: "career.studio",
      effects: [],
    });
    tasks.push(weeklyRound(hm(20, 5)));
  }

  if (weekday === 7) {
    // Alternate weeks: walking through a piece on the weeks from the term's first Sunday, problems on the others.
    const pieceWeek = Math.floor(daysBetween("2025-08-10", day) / 7) % 2 === 0;
    tasks.push({
      ref: "MOCK",
      title: pieceWeek ? "60-minute mock interview: walk through a piece" : "60-minute mock interview: problems aloud",
      startMin: hm(10),
      minutes: 60,
      xp: 30,
      details: pieceWeek ? "Your partner picks a map of yours and stops you to ask why. Ten minutes on what was unclear." : "Scale, slope and route problems, aloud. Next week is a piece.",
      substeps: ["Partner asks, you answer aloud", "Record it", "Three fixes"],
      goal: pieceWeek ? "career.placement" : "career.studio",
      effects: [c("mocks")],
    });
    tasks.push(upsolve(hm(11, 30)));
    tasks.push({
      ref: "PAID",
      title: "Paid drawing work",
      startMin: hm(12, 30),
      minutes: 60,
      xp: 15,
      details: "Small commissions and teaching. At most 6 hours a week in the term.",
      substeps: ["An hour on the best-paying open job"],
      goal: "career.placement",
      effects: [],
    });
    tasks.push({
      ref: "REVIEW",
      title: "Error log and weekly review",
      startMin: hm(14),
      minutes: 15,
      xp: 20,
      details: "Meters, XP, the error log (re-attempt problems from seven days ago), next week. Then the contest scan.",
      substeps: ["Meters on the Goals tab", "Error-log re-attempts", "Next week's list"],
      goal: "career",
      effects: [],
    });
  }

  return tasks;
}

const contest = (ref: string, title: string, startMin: number | null, minutes: number, xp: number, details: string): DeskTask => ({
  ...evening(ref, title, minutes, xp, `${details} Tick only if you competed.`, ["Check the date and time", "Compete"], "career.studio"),
  startMin,
  slot: startMin === null ? "evening" : undefined,
});

/** One-off dated tasks in the term: contests, checkpoints, deadlines. */
const TERM_DATED: Record<string, DeskTask[]> = {
  "2025-08-08": [evening("PARTNER", "Find a mock-interview partner", 30, 15, "Week one. Someone who will ask you questions every Sunday.", ["Ask two people on the course", "Fix Sundays at 10:00"], "career.studio")],
  "2025-08-15": [contest("CUP_FINAL", "The Student Atlas Cup: the final (if you advanced)", null, 60, 300, "Two days, in teams.")],
  "2025-08-17": [contest("MEASURE1", "The Open Measure, round 1 (online)", hm(15), 180, 150, "Online, on your own, free: estimating from maps against the clock.")],
  "2025-09-01": [evening("MEASURE2_DATE", "The Open Measure, round 2: find the date and the nearest centre", 10, 10, "Once round 1's results are out: the date, the centre, travel. Tell Butler the dates.", ["Results and dates", "Book travel", "Tell Butler"], "career.studio")],
  "2025-09-13": [contest("MEASURE2", "The Open Measure, round 2 (top 60 advance)", hm(14), 180, 400, "The casebook, plus everything above.")],
  "2025-09-15": [
    evening("CHECKPOINT1", "Checkpoint 1: reply rates, Pipeline 45, League 1100", 45, 40, "Reply rates by kind of studio. Move the hours to whichever replies most.", ["Reply rates, by kind of studio", "Pipeline at 45? League at 1100?"], "career.placement"),
  ],
  "2025-10-10": [
    evening("PRINT", "Explain plates, registration, overprint and paper grain aloud in five minutes", 15, 20, "The printing track is done when you can. Tick it only if you can.", ["Set a five-minute timer", "Explain all four aloud"], "career.studio", [c("print_basics")]),
    contest("MEASURE_FINAL", "The Open Measure: the final (if you made the top 60)", null, 60, 1000, "Sixty finalists. Talk to the people from the studios."),
  ],
  "2025-10-31": [
    evening("CHECKPOINT2", "Checkpoint 2: Pipeline 80 (175 applications, 120 letters, 4 conversations), League 1400", 30, 40, "The Pipeline meter on the Goals tab counts all three. Behind on conversations: go back to people who know your work, not to more applications.", ["Applications, letters, conversations: the meter", "League at 1400?"], "career.placement"),
  ],
  "2025-11-30": [
    evening("OFFER", "Signed offer deadline", 15, 3000, "Take the best signed offer by today. Tick only if it is signed; then mark the placement done on the Goals tab.", ["Signed?"], "career.placement"),
  ],
};

// ---- The placement, or what replaces it ------------------------------------------------------------

function placementTasks(day: DayString, weekday: number, signed: boolean): DeskTask[] {
  const tasks: DeskTask[] = [];
  if (signed) {
    if (weekday <= 5) {
      tasks.push({
        ...mentalMaths("AM", hm(7), 15, "Interview prep: mental maths, four questions aloud, one League sheet", ["Four questions aloud", "One League sheet"]),
        minutes: 45,
        effects: [{ counter: "drill_best", fromValue: true }, c("problems", 4), c("league_solved")],
      });
    } else if (weekday === 6) {
      tasks.push({ ref: "MOCK", title: "Mock interview (record it)", startMin: hm(10), minutes: 60, xp: 20, details: "Interview Readiness 85 by the end of the placement.", substeps: ["60 minutes, recorded", "Three fixes"], goal: "career.studio", effects: [c("mocks")] });
    }
  } else if (weekday <= 5) {
    // The fallback: paid work, full-time preparation, and one thing built at full speed.
    tasks.push(
      { ref: "PAID", title: "Paid drawing work (5 h)", startMin: hm(9), minutes: 300, xp: 50, details: "Commissions and teaching, the best-paying first.", substeps: ["Five hours on the best-paying work"], goal: "career.placement", effects: [] },
      { ref: "PREP", title: "Full-time interview prep (4 h)", startMin: hm(15), minutes: 240, xp: 40, details: "Two mocks a week, the casebook twice, the League every day. Target: Interview Readiness 90.", substeps: ["The casebook", "The timed drill", "League sheets"], goal: "career.studio", effects: [c("problems", 10)] },
    );
    if (day <= "2025-12-31" && (weekday === 1 || weekday === 3)) {
      tasks.push({ ref: "APPLY", title: "Applications and letters (5 + 5)", startMin: hm(20), minutes: 90, xp: 20, details: "Through December, 10 a week. A late offer overrides everything else.", substeps: ["5 applications", "5 letters"], goal: "career.placement", effects: [c("applications", 5), c("cold_emails", 5)] });
    }
  } else {
    tasks.push({ ref: "LAB", title: "Build at full speed (6 h): one map other people use", startMin: hm(9), minutes: 360, xp: 50, details: "The neighbourhood atlas, to a printed edition strangers pick up.", substeps: ["The next piece, finished", "Write it up"], goal: "career.placement", effects: [] });
  }

  const dated: Record<string, DeskTask> = {
    "2025-12-01": evening("SECOND_EDITION", "The neighbourhood atlas: a second printing, only if the first was used", 30, 20, "Only if the people it was drawn with asked for more. If they did not, write down why.", ["Count who asked", "Go or no-go"], "career.portfolio"),
    "2026-01-31": evening("DATED", "Two months in: ask about staying, and for a written reference", 20, 40, "The timeline for staying on, a written reference, and one number for the portfolio.", ["The timeline", "The reference", "One number"], "career.placement"),
    "2026-03-01": evening("DATED", "Checkpoint: Interview Readiness at 85", 20, 40, "The line the Meridian & Quay goal draws for 1 March.", ["Check the meter on the Goals tab"], "career.studio"),
  };
  if (dated[day]) tasks.push(dated[day]);
  return tasks;
}

function laterTasks(day: DayString, weekday: number): DeskTask[] {
  const tasks: DeskTask[] = [];
  if (weekday === 1 || weekday === 3 || weekday === 5) {
    tasks.push({
      ...mentalMaths("AM", hm(7), 15, "Mental maths + four interview questions", ["Four questions aloud"]),
      minutes: 45,
      effects: [{ counter: "drill_best", fromValue: true }, c("problems", 4)],
    });
  }
  if (weekday === 6) {
    tasks.push({ ref: "SAT", title: "Saturday: contest prep (3 h)", startMin: hm(10), minutes: 180, xp: 40, details: "The next contest, or the month's extra one from the scan. Past rounds, timed.", substeps: ["Pick the next contest on the calendar", "A past round, timed", "Review every miss"], goal: "career.studio", effects: [] });
  }
  if (day >= "2026-05-04" && day <= "2026-05-08") {
    tasks.push(evening("FULLTIME", "Full-time applications, week one of the cycle", 90, 40, "Week one matters most. Meridian & Quay first, then every studio that answered last time.", ["Every studio that is open", "Then the open list"], "career.studio", [c("applications", 4)]));
  }
  const dated: Record<string, DeskTask> = {
    "2026-06-13": contest("GRAND_SURVEY", "The Grand Survey: the open round", null, 240, 300, "The year's biggest invented contest."),
    "2026-07-01": evening("DECIDE", "No offer from a studio yet? Decide the branch", 60, 50, "List the offers, pick the best, and set the career goals again.", ["List the offers", "Pick", "Tell Butler, so the career goals can be set again"], "career"),
  };
  if (dated[day]) tasks.push(dated[day]);
  return tasks;
}

// ---- When a Desk task is not done ----------------------------------------------------------

/** Daily drills and rituals: a missed one is simply missed. */
const DROP_REFS = new Set([
  "MM", "MM_AM", "MM_PM", "AM", "REVIEW", "OFF", "PAID", "PREP", "BLIND_PUZZLE", "SKETCH_PREP", "STOPLOSS",
  // The reset's daily items and its contest: a missed one is simply missed (its queues carry the rest).
  "MMD", "LEAGUE_FILL", "HUNT", "CLOSES", "RACE_PREP", "RACE1", "RACE2",
  // The reset's written-out day: what is not done that night is dropped; the two that matter wait first
  // in the hunt's queue instead (hunt.ts, LEFT_OVER).
  "SHEET_LIST", "SCANS", "CAPTIONS", "FIRST_EIGHT", "BRIEF",
  // The term's League: an hour a day, a round a week, the morning after it.
  "LEAGUE", "ROUND", "UPSOLVE",
  // The Sunday scan, the monthly watch, and contests (a missed round is gone).
  "SCAN", "WATCH", "SKETCH_OPEN", "ATLAS_CUP", "CUP_FINAL", "GRAND_SURVEY",
]);
/** Weekly sessions: owed for a week, then superseded by the next one. */
const WEEK_REFS = new Set(["PM", "SAT", "PUZZLE", "LAB", "MOCK", "BOSS", "BOSS_PASS", "FULLTIME"]);

/** What a Desk task becomes when it is not done on its day; one-offs are owed until done. */
export function deskKeep(ref: string): Keep {
  // An item of one of the reset's queues waits in its queue, not among the one-offs.
  if (ref.startsWith("R-") || DROP_REFS.has(ref)) return "drop";
  if (WEEK_REFS.has(ref)) return "week";
  return "done";
}

/** The sprint's six blocks (A to E and the field hour, F) are sequences: each lane's orders, in the plan's order. */
export const LANES = ["A", "B", "C", "D", "E", "F"] as const;
export const SPRINT_FIRST: DayString = PHASES.sprintFirst;
export const SPRINT_DEADLINE: DayString = PHASES.sprintLast;

export interface LaneOrderSpec {
  orderDay: DayString;
  task: DeskTask;
  /** Laid straight after the order whenever it is laid: a boss fight's pass mark. */
  companion?: DeskTask;
}

/** Where each lane's block starts and how long it is, on a sprint block day. */
export const BLOCK_SLOTS: Record<string, { start: number; minutes: number }> = Object.fromEntries(BLOCKS.map((b) => [b.ref, { start: b.start, minutes: b.minutes }]));

/** A lane order's saved ref ("A@2025-07-08"), as a LIKE pattern for all of them. */
export const LANE_REF_PATTERN = `_@${SPRINT_MONTH}-__`;

/**
 * The sprint's orders, lane by lane. Under the work cap (`capped`) the
 * Sundays' boss fights join lane A and the reference sheets lane F, at their
 * Sundays: a boss comes once the lectures it tests are done, a sheet once its
 * field hours are, whichever day that falls on.
 */
export function sprintLanes(opts: { capped?: boolean } = {}): Record<string, LaneOrderSpec[]> {
  const out: Record<string, LaneOrderSpec[]> = { A: [], B: [], C: [], D: [], E: [], F: [] };
  for (const [dom, orders] of Object.entries(SPRINT)) {
    const orderDay = sprintDay(Number(dom));
    // A contest in a block's slot is its own dated task, not one of the lane's orders.
    for (const task of blockTasks(orders)) out[task.ref]?.push({ orderDay, task });
  }
  if (opts.capped) {
    for (const [dom, boss] of Object.entries(BOSSES)) {
      const [fight, pass] = bossTasks(boss, BLOCK_SLOTS.A.start);
      out.A.push({ orderDay: sprintDay(Number(dom)), task: { ...fight, ref: "A" }, companion: pass });
    }
    for (const [dom, sheet] of Object.entries(SHEETS)) {
      out.F.push({ orderDay: sprintDay(Number(dom)), task: { ...referenceSheet(sheet.n, sheet.topic, BLOCK_SLOTS.F.start), ref: "F", slot: undefined } });
    }
  }
  for (const lane of LANES) out[lane].sort((a, b) => a.orderDay.localeCompare(b.orderDay));
  return out;
}

/** A sprint day with the six blocks (not a Sunday). */
export function isSprintLaneDay(day: DayString): boolean {
  return day >= SPRINT_FIRST && day <= SPRINT_DEADLINE && isoWeekday(day) !== 7 && Boolean(SPRINT[Number(day.slice(8, 10))]);
}

// ---- The monthly sheet and the contest watch ----------------------------------------------------

/** One small published map a month: the first of each, and August's on the term's first day, with the rules written first. */
const MONTHLY_DAYS = new Set<DayString>([PHASES.termFirst, "2025-09-01", "2025-10-01", "2025-11-01"]);

function monthlySheet(day: DayString): DeskTask {
  const first = day === PHASES.termFirst;
  return {
    ref: "MONTHLY",
    title: first ? "The monthly sheet: one page of rules, then the first map" : "The monthly sheet: this month's map, and the log",
    startMin: null,
    slot: "any",
    minutes: first ? 60 : 30,
    xp: 15,
    details: `${first ? "The rules, fixed before you draw anything" : "Your rules from August"}: one place, one page, two inks, nothing copied. A rule you change is written in with its date.`,
    substeps: [...(first ? ["One page: the rules"] : []), "This month's place, drawn", "The log: hours, and what went wrong"],
    goal: "career.studio",
    effects: [],
  };
}

/** Contests whose dates are not out yet: checked on the first of each month until they are. */
const WATCH: Array<{ from: DayString; to: DayString; name: string }> = [
  { from: "2025-08-01", to: "2026-07-31", name: "the Grand Survey (last year: an open round in June)" },
  { from: "2025-09-01", to: "2025-09-30", name: "the Harbour Chart Prize (last year: entries by mid-October)" },
  { from: "2025-12-01", to: "2026-01-31", name: "the Winter Lantern Map (last year: February)" },
  { from: "2026-04-01", to: "2026-05-31", name: "the Two-Colour Prize (last year: June)" },
];

function watchTasks(day: DayString): DeskTask[] {
  if (day.slice(8, 10) !== "01") return [];
  const names = WATCH.filter((w) => day >= w.from && day <= w.to).map((w) => w.name);
  if (names.length === 0) return [];
  return [
    evening("WATCH", names.length === 1 ? "Contest watch: one to check" : `Contest watch: ${names.length} to check`, 10, 5, "Ten minutes: are the dates out? When one is, register the day it opens and tell Butler, so it goes on the calendar.", names.map((n) => `Check ${n}`), "career.studio"),
  ];
}

// ---- The overflow week ------------------------------------------------------------------------------

/**
 * Up to seven days off in the sprint, asked for whenever (leave or sick), push
 * the blocks' last orders into the week after it, while applications (Block E)
 * stay in the sprint's month. The term's own work starts after it.
 */
export const OVERFLOW_FIRST: DayString = PHASES.overflowFirst;
export const OVERFLOW_LAST: DayString = PHASES.overflowLast;
export const TERM_FIRST: DayString = PHASES.termFirst;
/** The sprint's days off are counted from here (its first two days are caught up instead). */
export const DAYS_OFF_FROM = sprintDay(3);

/** A block day of the overflow week: all seven of them, its Sunday included, so seven days off land on seven days. */
export function isOverflowLaneDay(day: DayString): boolean {
  return day >= OVERFLOW_FIRST && day <= OVERFLOW_LAST;
}

/** The overflow week's blocks: the sprint's slots for every lane but the applications' (E). */
function overflowBlocks(): DeskTask[] {
  return BLOCKS.filter((b) => b.ref !== "E").map((b) => ({ ref: b.ref, title: `${b.label} · ${BLOCK_WHAT[b.ref]}`, startMin: b.start, minutes: b.minutes, xp: b.xp, details: "", substeps: [], goal: b.goal, effects: [] }));
}

/** The final boss: the end of the sprint's work, on the overflow week's last day. */
function auditTasks(): DeskTask[] {
  return [
    {
      ref: "AUDIT",
      title: "FINAL BOSS: the audit",
      startMin: hm(21, 45),
      minutes: 30,
      xp: 40,
      details: "Score the portfolio honestly (Goals tab); someone who will not be kind reads it and says what they doubt. Pass: the meter at 85 or more.",
      substeps: ["Read the meter on the Goals tab", "Someone else reads it all", "Write down what they doubt"],
      goal: "career.portfolio",
      effects: [],
    },
    {
      ref: "AUDIT_PASS",
      title: "Final boss passed: Portfolio Strength at 85 or more",
      startMin: hm(22, 15),
      minutes: 0,
      xp: 60,
      details: "Enter the meter's score from the Goals tab.",
      substeps: [],
      goal: "career.portfolio",
      effects: [],
      kind: "score",
      target: { label: "Portfolio Strength", unit: "points", min: 85 },
    },
  ];
}

/**
 * Single days of the sprint that hold more or less than a block day.
 * `catchUps`: how many owed orders the day may add; `catchUpMaxMinutes`: only
 * orders that short; `skipLanes`, `skipRefs`: blocks and drills left out.
 */
export interface DayShape {
  /** The day's line at the top of Today. */
  label?: string;
  catchUps?: number;
  catchUpMaxMinutes?: number;
  skipLanes?: string[];
  skipRefs?: string[];
}

/** 3 to 6 July, catching up what the power cut on the 1st and 2nd cost: heavy, light, heavy, and a whole Sunday. */
const DAY_SHAPES: Record<DayString, DayShape> = {
  [sprintDay(3)]: { label: "July · catching up 1 and 2 July: a heavy day", catchUps: 1, catchUpMaxMinutes: 75 },
  [sprintDay(4)]: { label: "July · a light day: no making block, Block D, field hour or evening maths", catchUps: 0, skipLanes: ["B", "D", "F"], skipRefs: ["MM_PM"] },
  [sprintDay(5)]: { label: "July · a heavy day: every block, and the Sketch-Map Open" },
  [sprintDay(6)]: { catchUps: 6 },
};

export function dayShape(day: DayString): DayShape {
  return DAY_SHAPES[day] ?? {};
}

// ---- The day ------------------------------------------------------------------------

const WAKE = hm(6, 30);
const SPRINT_SLEEP = hm(22, 30);
const TERM_SLEEP = hm(23, 15);
/** The day of the sprint that offers the puzzle's bonus. */
const PUZZLE_DOM = 19;

/**
 * The Desk plan's part of a day. `placementSigned` picks the template after
 * the term; `minimumDay` is the stop-loss after two red days in a row: only
 * the morning's mental maths and Block A.
 */
export function deskDay(day: DayString, opts: { placementSigned?: boolean; minimumDay?: boolean; capped?: boolean; original?: boolean } = {}): DeskDay {
  const weekday = isoWeekday(day);
  const dom = Number(day.slice(8, 10));
  const withMinimum = (d: DeskDay): DeskDay => (opts.minimumDay ? { ...d, tasks: d.tasks.filter((t) => ["MM_AM", "A", "MM", "AM"].includes(t.ref)) } : d);

  // The reset: the day's work comes from its queues, laid out by the planner; here only what is dated.
  // `original` keeps the sprint's plan as written (the tests read it).
  if (!opts.original && day >= RAMP_FIRST && day <= RAMP_LAST) {
    // His own waking and lights out (settings), not the Desk plan's.
    return {
      phase: "ramp",
      label: "The reset: a few hours of deep work a day",
      tasks: [...(RAMP_DATED[day] ?? []), ...(day > SPRINT_DEADLINE ? [...(TERM_DATED[day] ?? []), ...watchTasks(day)] : [])],
      busy: [],
    };
  }

  if (day >= SET_UP_DAY && day < SPRINT_FIRST) {
    return {
      phase: "warmup",
      label: "The warm-up: rest, finish the short list, lights out by 22:30",
      tasks: [{ ...mentalMaths("MM", hm(21), 5, "Three timed drills"), startMin: null, slot: "evening" as const, minutes: 15 }, ...(WARM_UP[day] ?? [])],
      busy: [],
    };
  }

  if (day >= SPRINT_FIRST && day <= SPRINT_DEADLINE) {
    if (weekday === 7) {
      const catchUp = CATCH_UP_SUNDAYS.has(day);
      return withMinimum({
        phase: "sprint",
        label: catchUp
          ? "July · Sunday: catching up 1 and 2 July, no boss, no afternoon off"
          : BOSSES[dom] && !opts.capped
            ? `July · Sunday: BOSS ${Object.keys(BOSSES).indexOf(String(dom)) + 1}`
            : "July · Sunday",
        tasks: sundayTasks(dom, opts.capped, catchUp),
        busy: [],
        wakeMin: WAKE,
        sleepMin: SPRINT_SLEEP,
      });
    }
    const orders = SPRINT[dom];
    const tasks: DeskTask[] = [
      mentalMaths("MM_AM", hm(7), 5, "Mental maths, morning: three timed drills"),
      ...(orders ? blockTasks(orders) : []),
      mentalMaths("MM_PM", hm(21), 5, "Mental maths, evening: three drills, then tick off the day", ["Tick off everything you finished today"]),
    ];
    if (dom === PUZZLE_DOM) {
      tasks.push({ ref: "BLIND_PUZZLE", title: "Bonus: this month's Blind Contour puzzle, solved and sent in", startMin: hm(16, 30), minutes: 0, xp: 150, details: "Tick only if you sent in a correct answer.", substeps: [], goal: "career.studio", effects: [c("monthly_puzzle")] });
    }
    return withMinimum({ phase: "sprint", label: dayShape(day).label ?? "July · six blocks, asleep by 22:30", tasks, busy: SPRINT_BUSY, wakeMin: WAKE, sleepMin: SPRINT_SLEEP });
  }

  if (day >= OVERFLOW_FIRST && day <= OVERFLOW_LAST) {
    // The blocks take whatever the sprint still owes, its Sunday too (seven days off land on seven days);
    // applications and dated things keep their days.
    const pipelineDay = weekday === 2 || weekday === 4;
    return withMinimum({
      phase: "sprint",
      label: "July's overflow week: the blocks the days off pushed here",
      tasks: [
        mentalMaths("MM_AM", hm(7), 5, "Mental maths, morning: three timed drills"),
        ...overflowBlocks(),
        // Applications keep their dates: the term's Tuesday and Thursday pipeline, in Block E's slot.
        ...(pipelineDay ? [pipelineTask(hm(19, 45))] : [mentalMaths("MM_PM", hm(21), 5, "Mental maths, evening: three drills, then tick off the day", ["Tick off everything you finished today"])]),
        ...(TERM_DATED[day] ?? []),
        ...watchTasks(day),
        ...(day === OVERFLOW_LAST ? auditTasks() : []),
      ],
      busy: SPRINT_BUSY,
      wakeMin: WAKE,
      sleepMin: SPRINT_SLEEP,
    });
  }

  if (day >= TERM_FIRST && day <= PHASES.termLast) {
    return withMinimum({
      phase: "term",
      label: "The term · about 25 hours a week",
      tasks: [
        ...termTasks(day, weekday, Boolean(opts.placementSigned)),
        ...(weekday === 7 ? [contestScan(hm(14, 15))] : []),
        ...(MONTHLY_DAYS.has(day) ? [monthlySheet(day)] : []),
        ...(TERM_DATED[day] ?? []),
        ...watchTasks(day),
      ],
      busy: [],
      wakeMin: WAKE,
      sleepMin: TERM_SLEEP,
    });
  }

  if (day >= PHASES.placementFirst && day <= PHASES.placementLast) {
    const signed = Boolean(opts.placementSigned);
    return withMinimum({
      phase: signed ? "placement" : "fallback",
      label: signed ? "The placement · 8 hours a week of prep beside it" : "The winter without a placement · the fallback",
      tasks: [...placementTasks(day, weekday, signed), ...(weekday === 7 ? [contestScan(null)] : []), ...watchTasks(day)],
      busy: [],
    });
  }

  if (day >= PHASES.laterFirst && day <= PHASES.laterLast) {
    return withMinimum({
      phase: "later",
      label: "Spring and summer · full-time applications first; contests on Saturdays",
      tasks: [...laterTasks(day, weekday), ...(weekday === 7 ? [contestScan(null)] : []), ...watchTasks(day)],
      busy: [],
    });
  }

  return { phase: "none", label: "", tasks: [], busy: [] };
}
