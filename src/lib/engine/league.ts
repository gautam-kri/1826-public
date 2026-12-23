import type { DayString } from "@/lib/engine/dates";
import type { DeskTask } from "@/lib/engine/desk";
import { item, pad } from "@/lib/engine/item";

/**
 * The Contour League: a made-up online contest where a landscape is read from
 * its contour lines, with a rating that goes up and down. First eighteen
 * sessions in order (the queue R-LG, an hour each), then a topic a week in the
 * term, with a rated round every week and the sheet that stopped him redone
 * the day after. The site and every sheet in it are invented. Pure.
 */

/** The rating the plan is after. */
export const LEAGUE_TARGET = 1600;

const LEAGUE_SITE = "https://contour-league.example";

/** A practice sheet: its number and letter, its name, its rating. */
type Sheet = [id: string, name: string, rating: number];

export function sheetUrl(id: string): string {
  const [, contest, index] = /^(\d+)([A-Z]\d?)$/.exec(id)!;
  return `${LEAGUE_SITE}/sheet/${contest}/${index}`;
}

/** The most-solved sheets in a rating band. */
const bandUrl = (from: number, to: number) => `${LEAGUE_SITE}/sheets?order=solved&rating=${from}-${to}`;

const listOf = (sheets: Sheet[]) => sheets.map(([id, name, rating]) => `- ${name} (${rating}): ${sheetUrl(id)}`).join("\n");

const HOW = `How each one goes: look at the whole sheet twice, find the highest and the lowest point, say the shape of the land in one sentence, then draw. Stuck for 20 minutes: open the notes, read only as far as the idea, close them, and draw it yourself. Write every sheet you needed help with in the league log and redo it a week later without looking.`;

interface Session {
  title: string;
  /** What to read or know before the sheets. */
  learn: string;
  sheets: Sheet[];
}

/** Three sheets for a session, numbered so that no two sessions share one. */
const three = (n: number, names: [string, string, string], rating: number): Sheet[] =>
  names.map((name, i) => [`${100 + n}${"ABC"[i]}`, name, rating + i * 100]);

export const LEAGUE_SESSIONS: Session[] = [
  { title: "set up, and your first accepted sheet", learn: "Pencil, tracing paper, a soft rubber. Make an account, read the rules once, and copy the blank sheet that every answer starts from.", sheets: three(1, ["Molehill", "Two Hills", "The Pond"], 600) },
  { title: "contour spacing and slope", learn: "Lines close together are steep, lines far apart are gentle. The interval is printed in the corner: read it first, every time.", sheets: three(2, ["Gentle Side", "Steep Side", "Ski Run"], 700) },
  { title: "valleys and ridges", learn: "Contours point uphill where a stream runs and downhill along a ridge. Draw the streams first and the ridges fall out.", sheets: three(3, ["V for Valley", "Long Ridge", "Three Streams"], 700) },
  { title: "saddles and passes", learn: "Between two summits there is a low point that is also a high point. Look for two sets of closed lines facing each other.", sheets: three(4, ["The Saddle", "Mule Pass", "Twin Peaks"], 800) },
  { title: "cross-sections", learn: "Lay a strip of paper across the map, mark each contour, then drop the marks onto a scale. The profile is honest where the eye is not.", sheets: three(5, ["Slice One", "Slice Two", "Railway Cutting"], 800) },
  { title: "line of sight", learn: "Draw the profile between two points, then a straight line between them. Anything above the line is in the way.", sheets: three(6, ["Lighthouse", "Signal Hill", "Who Sees Whom"], 900) },
  { title: "drainage basins", learn: "Water leaves a point at right angles to the contour. Follow it down from every corner and the watershed draws itself.", sheets: three(7, ["Rain on the Roof", "Divide", "Where It Goes"], 900) },
  { title: "gradient by number", learn: "Rise over run, in the same units. One in ten, ten per cent and six degrees are the same hill.", sheets: three(8, ["Cart Road", "One in Seven", "The Tram"], 900) },
  { title: "spot heights and missing lines", learn: "Between two known heights the lines are evenly spaced until something says otherwise. Fill in the whole lines first.", sheets: three(9, ["Faded Map", "Coffee Stain", "Torn Corner"], 1000) },
  { title: "paths of least effort", learn: "A path that keeps its gradient under a limit crosses the contours at a constant slant. Walk your dividers up the hill.", sheets: three(10, ["Donkey Track", "Switchback", "The Long Way"], 1000) },
  { title: "coasts and tides", learn: "The coast is one contour among many, and it moves. Draw it at high water and at low water before you answer.", sheets: three(11, ["Low Tide", "Causeway", "Mud Flats"], 1000) },
  { title: "cliffs, quarries and made ground", learn: "Contours that touch are a cliff; contours that run ruler-straight were made by people.", sheets: three(12, ["The Quarry", "Sea Stack", "Embankment"], 1000) },
  { title: "area and volume", learn: "Count squares, whole ones and then halves. For a volume, average the areas of two neighbouring contours and multiply by the interval.", sheets: three(13, ["Reservoir", "Spoil Heap", "Fill the Hole"], 1100) },
  { title: "two maps of one place", learn: "Find three points that did not move, line the maps up on them, and only then look for what changed.", sheets: three(14, ["Before and After", "New Road", "The Lost Farm"], 1100) },
  { title: "reading at speed, 1", learn: "Ten seconds: highest, lowest, which way the water runs. Say it before you pick up the pencil.", sheets: three(15, ["Ten Seconds", "Quick Look", "Glance"], 1000) },
  { title: "drawing from a description", learn: "Read the whole paragraph first. Place the water, then the high ground, then everything that is only 'near' something.", sheets: three(16, ["As Told", "The Walker's Letter", "Second Hand"], 1100) },
  { title: "generalising", learn: "At a smaller scale most of it has to go. Keep what a traveller would miss, and drop the rest without regret.", sheets: three(17, ["Half Size", "Pocket Map", "Postage Stamp"], 1100) },
  { title: "a mock round", learn: "Three sheets, seventy minutes on the clock, nothing looked up. Mark them yourself afterwards.", sheets: three(18, ["Round Zero A", "Round Zero B", "Round Zero C"], 1000) },
];

const ACCEPTED = { kind: "score" as const, target: { label: "Accepted this session", unit: "sheets" } };
const SOLVED = [{ counter: "league_solved", fromValue: true }];

export const LEAGUE_QUEUE: DeskTask[] = LEAGUE_SESSIONS.map((s, i) =>
  item(
    `R-LG-${pad(i + 1)}`,
    "career.league",
    60,
    `Contour League ${i + 1} of ${LEAGUE_SESSIONS.length}: ${s.title}`,
    [s.learn, listOf(s.sheets), HOW].join("\n\n"),
    ["10 minutes: the idea, from the notes below", `The sheets, in order: ${s.sheets.map((p) => p[1]).join(", ")}`, "League log: the ones you needed help with", "Enter how many were accepted"],
    SOLVED,
    ACCEPTED,
  ),
);

/** When the eighteen sessions are done before the term starts. */
export function leagueKeep(): DeskTask {
  return item(
    "LEAGUE_FILL",
    "career.league",
    60,
    "Contour League: an hour at the edge of what you can do",
    `Two or three sheets rated 100 to 200 above what you solve comfortably, the most-solved first: ${bandUrl(1100, 1200)}\n\n${HOW}`,
    ["Redo one from the league log that is a week old", "Two or three new ones", "Enter how many were accepted"],
    SOLVED,
    ACCEPTED,
  );
}

/** The first rated round once he has trained. */
export function firstRound(): DeskTask {
  return item(
    "ROUND",
    "career.league",
    120,
    "Your first rated round: Contour League, 20:00",
    `${LEAGUE_SITE}/rounds. Register before 19:55. Two hours. One accepted sheet is a normal first result, and two a good one.

A new account starts on a low number and is lifted over its first six rounds, so judge nothing by the rating until then. Read every sheet once in the first ten minutes.`,
    ["Register before 19:55", "Two hours, nothing looked up", "One line in the league log: what stopped you", "Enter how many were accepted"],
    SOLVED,
    { ...ACCEPTED, startMin: 20 * 60, track: "league" },
  );
}

// ---- The term: a topic a week ----------------------------------------------------------------

interface Week {
  from: DayString;
  topic: string;
  learn: string;
  sheets: Sheet[];
}

const eight = (n: number, words: string, rating: number): Sheet[] =>
  words.split(", ").map((name, i) => [`${200 + n}${"ABCDEFGH"[i]}`, name, rating + Math.floor(i / 2) * 100]);

export const LEAGUE_WEEKS: Week[] = [
  { from: "2025-08-08", topic: "everything so far, at 1100 to 1200", learn: "No new idea this week. You are building speed: the shape of the land within a minute, the drawing within fifteen.", sheets: eight(1, "Old Friends, Back Garden, Sunday Walk, Cricket Pitch, Mill Race, Hedgerow, Bus Route, The Allotments", 900) },
  { from: "2025-08-18", topic: "watersheds, harder", learn: "Two basins that nearly meet, and rivers that change their mind. Trust the right angle, not the picture.", sheets: eight(2, "Captured River, Bog, The Sluice, Oxbow, Karst, Sinkhole, Spring Line, Delta", 1100) },
  { from: "2025-08-25", topic: "line of sight, harder", learn: "Curvature and trees both matter over a long distance. Add them to the profile before you draw the line.", sheets: eight(3, "Two Towers, Treeline, Harbour Light, The Watchman, Radio Mast, Over the Horizon, Dead Ground, Relay", 1100) },
  { from: "2025-09-01", topic: "projections", learn: "Every flat map lies about something. Ask which: area, angle, distance or direction.", sheets: eight(4, "Orange Peel, Great Circle, Stretched North, Equal Shares, Compass Rose, Polar View, Two Sheets, Cut Globe", 1200) },
  { from: "2025-09-08", topic: "paths and costs, 1", learn: "Give every square a cost, then keep the cheapest way to reach it. Work outwards from the start and never go back.", sheets: eight(5, "Marsh Crossing, Shortest Day, Toll Road, Pack Horse, Two Bridges, Night March, The Ferry, Dry Feet", 1200) },
  { from: "2025-09-15", topic: "networks: roads, rails and rivers", learn: "Forget the distances and keep what joins what. Count the ends that meet at each point.", sheets: eight(6, "Seven Bridges, Branch Line, Ring Road, One Way, Junction, Milk Round, Dead End, Loop", 1200) },
  { from: "2025-09-22", topic: "choosing what to leave out, with a reason", learn: "Say what the map is for in one sentence. Anything that does not serve the sentence goes.", sheets: eight(7, "Tourist Map, Fire Map, For a Cyclist, For a Child, Shop Window, Night Map, Two Colours, One Colour", 1200) },
  { from: "2025-09-29", topic: "merging surveys", learn: "Two surveys never quite agree. Find the points both of them trust, and spread the difference.", sheets: eight(8, "Seam, Two Scales, Old and New, Borderland, Third Opinion, Drift, Patchwork, The Join", 1300) },
  { from: "2025-10-06", topic: "paths and costs, 2", learn: "Two costs at once: time and height. Keep every route that is not beaten on both.", sheets: eight(9, "Time or Climb, The Postman, Supply Line, Two Loads, Last Light, Snow Line, Relay Race, Detour", 1300) },
  { from: "2025-10-13", topic: "sampling: heights from few points", learn: "Near points matter more than far ones. Decide how much more before you begin, and stay with it.", sheets: eight(10, "Six Wells, Guess the Hill, Sparse, Lead Line, Soundings, Weather Balloon, Gaps, Best Guess", 1400) },
  { from: "2025-10-20", topic: "error, and saying how big it is", learn: "A height without its error is a rumour. Carry the error through every step.", sheets: eight(11, "Plus or Minus, Long Chain, Closed Loop, Bad Tape, Two Instruments, Rounding, Drifted Clock, Honest Map", 1400) },
];

/** After the last topic: mixed work. */
const MIXED_FROM: DayString = "2025-10-27";

/** The week's topic on a term day; null once the mixed work starts. */
function leagueWeek(day: DayString): Week | null {
  if (day >= MIXED_FROM) return null;
  return [...LEAGUE_WEEKS].reverse().find((w) => day >= w.from) ?? LEAGUE_WEEKS[0];
}

/** The term's daily hour. */
export function leagueHour(day: DayString, startMin: number | null, opts: { ref?: string; minutes?: number; slot?: DeskTask["slot"] } = {}): DeskTask {
  const minutes = opts.minutes ?? 60;
  const week = leagueWeek(day);
  const title = week ? `Contour League: ${week.topic}` : "Contour League: mixed sheets at 1500 to 1700, timed";
  const details = week
    ? `${week.learn}\n\nThis week's list, in order; do the next one you have not done:\n\n${listOf(week.sheets)}\n\nThe list done early: the most-solved at your level, ${bandUrl(1300, 1400)}\n\n${HOW}`
    : `The target's own level. A sheet gets 40 minutes, no topic given, as in a round: ${bandUrl(1500, 1700)}\n\n${HOW}`;
  return item(
    opts.ref ?? "LEAGUE",
    "career.league",
    minutes,
    title,
    details,
    ["The next sheet on the list", "Stuck for 20 minutes: the notes, only as far as the idea", "Enter how many were accepted"],
    SOLVED,
    { ...ACCEPTED, startMin, slot: startMin === null ? (opts.slot ?? "any") : undefined },
  );
}

/** Tuesday and Thursday, before class: what he once needed help with, again, then one against the clock. */
export function leagueBeforeClass(startMin: number): DeskTask {
  return item(
    "AM",
    "career.league",
    45,
    "Contour League before class: redo two from your log, then one against the clock",
    `Two sheets from the league log that are at least a week old, drawn from nothing: if the idea comes at once, cross them off for good. Then one new sheet at your own rating, 25 minutes on the clock: ${bandUrl(1100, 1300)}`,
    ["Two from the league log, a week old or more", "One new, 25 minutes, no notes", "Enter how many were accepted"],
    SOLVED,
    { ...ACCEPTED, startMin, slot: undefined },
  );
}

/** Every week: a rated round. */
export function weeklyRound(startMin: number): DeskTask {
  return item(
    "ROUND",
    "career.league",
    120,
    "This week's rated round in the Contour League",
    `Rounds are listed at ${LEAGUE_SITE}/rounds. Enter the one that fits, whichever day it falls, and tick this then. None this week: a past round you have not seen, on the clock.\n\nOne round a week is what moves the rating; practice without rounds does not.`,
    ["Register before it starts", "The whole round, nothing looked up", "One line in the league log: what stopped you", "Enter how many were accepted"],
    SOLVED,
    { ...ACCEPTED, startMin, slot: undefined },
  );
}

/** The day after: the sheet that stopped him, and the new rating on the bar. */
export function upsolve(startMin: number): DeskTask {
  return item(
    "UPSOLVE",
    "career.league",
    60,
    "Finish this week's round, then enter your rating",
    `The first sheet you could not do, then the one after it. Fifteen minutes on your own again before the notes. This hour is worth more than any other in the week.\n\nThen enter the rating on your profile: it moves the bar on the Goals tab. The plan is ${LEAGUE_TARGET} by the end of the term.`,
    ["The first sheet you could not do", "The next one", "Enter the rating on your league profile"],
    [{ goalKey: "career.league", fromValue: true }, { counter: "league_rating", fromValue: true }],
    { kind: "score", target: { label: "League rating", unit: "rating" }, startMin, slot: undefined },
  );
}

