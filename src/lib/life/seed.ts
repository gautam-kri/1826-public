import type { CampaignMode, DaySlot, GoalCategory, GoalModel, TaskKind } from "@/lib/db/types";
import { OWNER, PHASES } from "@/config/owner";
import type { Effect } from "@/lib/engine/goals";
import type { TaskTarget } from "@/lib/engine/desk";
import { CLASSICS } from "@/lib/life/classics";

/**
 * What the app starts with: the demo person's goals, the routines that put
 * them on the list every day, the Fun tab's first entries, one trip's leave
 * and one month's ukulele campaign. All of it is made up. Seeded once per
 * account; everything is editable afterwards.
 */

export interface SeedGoal {
  key: string;
  parent: string | null;
  category: GoalCategory;
  title: string;
  tagline?: string;
  description?: string;
  quote?: string;
  model: GoalModel;
  unit?: string;
  start?: number;
  target?: number;
  current?: number;
  estHours?: number;
  weight?: number;
  status?: "active" | "reserve";
  startDate?: string;
  endDate?: string;
  meta?: Record<string, unknown>;
}

const LEONARDO = "Iron rusts from disuse; water loses its purity from stagnation. — after Leonardo da Vinci's notebooks";

/** The places his maps can be seen. */
export const SHELVES = ["The town library", "The walkers' club", "The harbour café", "The school on Mill Lane", "The Sunday market"];

/**
 * Rough hours of focused work, so the timeline can say whether a goal fits in
 * the days chosen. Counted and measured goals are not filled by these; they
 * can be changed in Settings.
 */
export const EST_HOURS: Record<string, number> = {
  "main.presence.site.rebuild": 12,
  "main.presence.site.posts": 60,
  "main.presence.zine.setup": 6,
  "main.presence.zine.issues": 240,
  "main.mind.ukulele.chords": 15,
  "main.mind.ukulele.songs": 40,
  "main.mind.ukulele.birthday": 5,
  "main.mind.knots.basic": 6,
  "main.mind.knots.net": 25,
  "main.mind.stars.ten": 5,
  "main.mind.stars.sextant": 30,
  "main.mind.birds": 40,
};

let order = 0;
const g = (goal: SeedGoal): SeedGoal & { sort: number } => ({
  ...goal,
  estHours: goal.estHours ?? EST_HOURS[goal.key] ?? (goal.key.startsWith("main.presence.shelves.") ? 0.5 : undefined),
  sort: order++,
});

export const SEED_GOALS: Array<SeedGoal & { sort: number }> = [
  // ---- The main goals ----
  g({
    key: "main.presence",
    parent: null,
    category: "main",
    title: "Work in public",
    tagline: "Maps people can find, and a name they remember.",
    description: "A website that opens on a map, a small printed magazine, and a sheet on the wall of every place that will have one.",
    model: "checklist",
  }),
  g({ key: "main.presence.site", parent: "main.presence", category: "main", title: "The website: the first screen is a map", model: "checklist", weight: 2 }),
  g({ key: "main.presence.site.rebuild", parent: "main.presence.site", category: "main", title: "Rebuilt around the six best maps", model: "count", target: 1 }),
  g({ key: "main.presence.site.posts", parent: "main.presence.site", category: "main", title: "A note with every finished map (24)", model: "count", unit: "notes", target: 24, weight: 2 }),
  g({ key: "main.presence.zine", parent: "main.presence", category: "main", title: "Small Hours, a printed magazine of night maps", tagline: "Sixteen pages, two inks, four times a year.", model: "checklist", weight: 3 }),
  g({ key: "main.presence.zine.setup", parent: "main.presence.zine", category: "main", title: "Name, size, paper and a printer who answers", model: "count", target: 1 }),
  g({ key: "main.presence.zine.issues", parent: "main.presence.zine", category: "main", title: "Sixteen issues printed", model: "count", unit: "issues", target: 16, weight: 3 }),
  g({ key: "main.presence.zine.readers", parent: "main.presence.zine", category: "main", title: "500 people who asked for the next one", model: "metric", unit: "readers", start: 0, target: 500, weight: 2 }),
  g({ key: "main.presence.shelves", parent: "main.presence", category: "main", title: "On five walls in town", tagline: "A framed sheet in each, with a card that says who drew it.", model: "checklist" }),
  ...SHELVES.map((place, i) => g({ key: `main.presence.shelves.${i}`, parent: "main.presence.shelves", category: "main", title: place, model: "count", target: 1 })),

  g({
    key: "main.wander",
    parent: null,
    category: "main",
    title: "Places",
    tagline: "Fill the Fun tab.",
    description: "Every trip and first time on the Fun tab. This bar is how much of that list has happened.",
    model: "fun",
  }),

  g({ key: "main.body", parent: null, category: "main", title: "Strong and rested", tagline: "Able to carry the tripod up the hill, and to sleep after it.", quote: LEONARDO, model: "checklist" }),
  g({ key: "main.body.workout", parent: "main.body", category: "main", title: "Exercise", tagline: "Five days a week.", model: "effort", estHours: 500, weight: 3 }),
  g({ key: "main.body.diet", parent: "main.body", category: "main", title: "Food: days on target", model: "count", unit: "days", target: 1200, weight: 2 }),
  g({ key: "main.body.stretch", parent: "main.body", category: "main", title: "Stretching, for a drawing back", model: "count", unit: "sessions", target: 1500 }),
  g({ key: "main.body.sleep", parent: "main.body", category: "main", title: "Lights out on time", model: "count", unit: "nights", target: 1500 }),

  g({
    key: "main.mind",
    parent: null,
    category: "main",
    title: "Curious mind",
    tagline: "Things worth knowing that nobody will ask about.",
    description: "Not all at once: put one on the timeline for a month at a time (Goals → the goal → Put it on the timeline).",
    model: "checklist",
  }),
  g({ key: "main.mind.ukulele", parent: "main.mind", category: "main", title: "Learn the ukulele", model: "checklist", weight: 2 }),
  g({ key: "main.mind.ukulele.chords", parent: "main.mind.ukulele", category: "main", title: "Eight chords, clean", model: "count", unit: "chords", target: 8 }),
  g({ key: "main.mind.ukulele.songs", parent: "main.mind.ukulele", category: "main", title: "Six songs, start to finish", model: "count", unit: "songs", target: 6, weight: 2 }),
  g({ key: "main.mind.ukulele.birthday", parent: "main.mind.ukulele", category: "main", title: "Play one at Aunt Wilhelmina's birthday", model: "count", target: 1 }),
  g({ key: "main.mind.portuguese", parent: "main.mind", category: "main", title: "Portuguese, to conversational (B1)", description: "For the old coastal charts, and for ordering lunch.", model: "effort", estHours: 400, weight: 2 }),
  g({ key: "main.mind.go", parent: "main.mind", category: "main", title: "The game of Go: 1500", description: "Set your current rating in Settings: the bar runs from there.", model: "metric", unit: "rating", start: 800, target: 1500 }),
  g({ key: "main.mind.knots", parent: "main.mind", category: "main", title: "Knots", model: "checklist", weight: 0.5 }),
  g({ key: "main.mind.knots.basic", parent: "main.mind.knots", category: "main", title: "Ten knots, behind your back", model: "count", unit: "knots", target: 10 }),
  g({ key: "main.mind.knots.net", parent: "main.mind.knots", category: "main", title: "A net that holds a melon", model: "count", target: 1 }),
  g({ key: "main.mind.stars", parent: "main.mind", category: "main", title: "Finding your way by the stars", model: "checklist" }),
  g({ key: "main.mind.stars.ten", parent: "main.mind.stars", category: "main", title: "Ten stars by name", model: "count", unit: "stars", target: 10 }),
  g({ key: "main.mind.stars.sextant", parent: "main.mind.stars", category: "main", title: "Your own latitude, by sextant, within ten kilometres", model: "count", target: 1, weight: 2 }),
  g({ key: "main.mind.birds", parent: "main.mind", category: "main", title: "Forty birds by their song", model: "count", unit: "birds", target: 40, weight: 0.5, status: "reserve" }),

  g({ key: "main.kin", parent: null, category: "main", title: "People", tagline: "Ring Aunt Wilhelmina; go somewhere with friends.", model: "checklist" }),
  g({ key: "main.kin.calls", parent: "main.kin", category: "main", title: "Aunt Wilhelmina: every Sunday and once midweek", model: "count", unit: "calls", target: 500 }),
  g({ key: "main.kin.trips", parent: "main.kin", category: "main", title: "Five trips with friends", model: "count", unit: "trips", target: 5, weight: 2 }),

  // ---- Career: the Desk plan ----
  g({
    key: "career",
    parent: null,
    category: "career",
    title: "The Desk plan",
    tagline: "A studio placement this winter, then a staff cartographer's desk.",
    description:
      "Win a paid placement at a map studio for the winter, with a field atlas anyone can open, while map studies take the most hours and the Contour League keeps the eye quick. Then apply for a staff desk at Meridian & Quay and the studios like it when hiring opens in May 2026.",
    model: "checklist",
  }),
  g({
    key: "career.portfolio",
    parent: "career",
    category: "career",
    title: "A portfolio nobody puts down",
    tagline: "Portfolio Strength at 85 by the end of September: one page, and work anyone can open.",
    model: "meter",
    target: 85,
    startDate: PHASES.resetCountedFrom,
    endDate: "2025-09-30",
    meta: { meter: "portfolio" },
  }),
  g({
    key: "career.placement",
    parent: "career",
    category: "career",
    title: "A paid studio placement for the winter",
    tagline: "Signed by 30 November 2025. The Pipeline meter: 45 by 15 Sep, 80 by 31 Oct.",
    description: "Three ways in: people who know the work (the likeliest), small studios written to directly, and the big houses' own pages. Mark it done when the offer is signed.",
    model: "meter",
    target: 100,
    startDate: PHASES.resetCountedFrom,
    endDate: PHASES.termLast,
    meta: { meter: "pipeline" },
  }),
  g({
    key: "career.league",
    parent: "career",
    category: "career",
    title: "Contour League 1600 by the end of the term",
    tagline: "From nothing to Navigator: 1200 by the end of September, 1400 by the end of October.",
    description: "Reading a landscape from its lines, against the clock. The bar is the latest rating.",
    model: "metric",
    unit: "rating",
    start: 0,
    target: 1600,
    startDate: PHASES.resetCountedFrom,
    endDate: PHASES.termLast,
  }),
  g({
    key: "career.studio",
    parent: "career",
    category: "career",
    title: "Staff cartographer at Meridian & Quay",
    tagline: "Interview Readiness: 45 by 31 Jul, 70 by 31 Oct, 85 by 1 Mar 2026.",
    description: "Full-time hiring opens around May 2026: apply in week one. Meridian & Quay, the Coastal Office, Blackthorn Atlas, Northlight.",
    model: "meter",
    target: 85,
    endDate: "2026-03-01",
    meta: { meter: "readiness" },
  }),

  // ---- Vault ----
  g({
    key: "vault.classics",
    parent: null,
    category: "vault",
    title: "Watch the silent classics",
    tagline: "A century old and still funny.",
    description: "A short list with how many episodes each has. Seen some already? Tick them in Settings → Watch list. Log one from Today: “watched 2 episodes of Les Vampires”.",
    model: "checklist",
    status: "reserve",
  }),
  ...CLASSICS.map((c, i) =>
    g({
      key: `vault.classics.${i}`,
      parent: "vault.classics",
      category: "vault",
      title: c.title,
      model: "count",
      unit: c.episodes === 1 ? "film" : "episodes",
      target: c.episodes,
      status: "reserve",
      meta: { kind: c.kind, year: c.year },
    }),
  ),
];

/** The skill each top-level goal trains on the Rank tab. */
export const SKILL_BY_ROOT: Record<string, string> = {
  "main.presence": "presence",
  "main.wander": "wander",
  "main.body": "body",
  "main.mind": "mind",
  "main.kin": "kin",
  career: "desk",
};

// ---- Routines -------------------------------------------------------------------------

export interface SeedRoutine {
  key: string;
  goal: string | null;
  title: string;
  details: string;
  substeps: string[];
  weekdays: number[];
  variants?: Record<string, { title?: string; details?: string; substeps?: string[]; minutes?: number; slot?: DaySlot }>;
  slot: DaySlot;
  minutes: number;
  kind: TaskKind;
  target?: TaskTarget & { counter?: string };
  xp?: number;
  onLeave?: boolean;
  /** Lower goes first when the day is laid out. */
  sort: number;
}

const EVERY_DAY = [1, 2, 3, 4, 5, 6, 7];

const exercise = (name: string, substeps: string[]) => ({ title: `Exercise: ${name}`, substeps });

export const SEED_ROUTINES: SeedRoutine[] = [
  {
    key: "lights_out",
    goal: "main.body.sleep",
    title: "Lights out: pencils down, in bed",
    details: "Tick it as you get into bed, or tomorrow morning if you forgot.",
    substeps: ["Phone on charge, in the hall", "Lights out"],
    weekdays: EVERY_DAY,
    slot: "night",
    minutes: 0,
    kind: "task",
    xp: 5,
    sort: 0,
  },
  {
    key: "wake",
    goal: null,
    title: "Up: water, and a look out of the window",
    details: "What is the weather doing? Write it on the corner of today's sheet.",
    substeps: ["Out of bed at the alarm", "A glass of water", "The weather, in three words"],
    weekdays: EVERY_DAY,
    slot: "wake",
    minutes: 5,
    kind: "task",
    xp: 3,
    sort: 1,
  },
  {
    key: "stretch",
    goal: "main.body.stretch",
    title: "Stretch: neck, wrists, back",
    details: "Ten minutes, before the desk has had a chance to undo it.",
    substeps: ["Neck and shoulders", "Wrists and fingers", "Back, against the wall"],
    weekdays: EVERY_DAY,
    slot: "wake",
    minutes: 10,
    kind: "task",
    xp: 3,
    onLeave: true,
    sort: 2,
  },
  {
    key: "tidy",
    goal: null,
    title: "Tidy the desk for tomorrow",
    details: "Boots by the door, bag packed, tomorrow's sheet on top.",
    substeps: ["Pencils sharpened", "Bag packed", "Tomorrow's sheet on top"],
    weekdays: EVERY_DAY,
    slot: "night",
    minutes: 10,
    kind: "task",
    xp: 3,
    sort: 3,
  },
  {
    key: "workout",
    goal: "main.body.workout",
    title: "Exercise",
    details: "A plain default until you write your own in Settings → Routines.",
    substeps: [],
    weekdays: [1, 2, 3, 5, 6],
    variants: {
      "1": exercise("the hill, twice", ["Warm up on the flat", "Up and down, steadily", "Again, a little faster"]),
      "2": exercise("strength", ["Warm-up: 5 minutes", "Squats, press-ups, rows: three rounds", "Carry something heavy, both sides"]),
      "3": exercise("a swim", ["Ten easy lengths", "Ten that are not", "Two on your back"]),
      "5": exercise("strength", ["Warm-up: 5 minutes", "Lunges, planks, pull-ups: three rounds", "Stretch before you sit down"]),
      "6": exercise("the long walk", ["A path you have not mapped", "Count your paces for the first kilometre"]),
    },
    slot: "evening",
    minutes: 45,
    kind: "task",
    sort: 4,
  },
  {
    key: "diet",
    goal: "main.body.diet",
    title: "Eat under {kcal} kcal",
    details: "Three proper meals and something green with each. Tonight, enter the day's total: going over trims the next three days a little.",
    substeps: ["Three proper meals", "Something green with each", "Tonight: enter the total"],
    weekdays: EVERY_DAY,
    slot: "night",
    minutes: 10,
    kind: "target",
    target: { label: "Calories today", unit: "kcal" },
    xp: 10,
    sort: 5,
  },
  {
    key: "aunt",
    goal: "main.kin.calls",
    title: "Ring Aunt Wilhelmina",
    details: "Ten minutes is enough. Ask one real question and remember the answer for next time.",
    substeps: ["Ring", "One real question"],
    weekdays: [3, 7],
    variants: { "7": { title: "The Sunday call to Aunt Wilhelmina", minutes: 20, slot: "afternoon" } },
    slot: "midday",
    minutes: 15,
    kind: "task",
    xp: 5,
    sort: 6,
  },
];

// ---- The Fun tab, leave and the month's campaign -----------------------------------------

export const SEED_FUN = [
  { key: "ferry", title: "Ferry-hopping round Greece", description: "Ten days, seven islands, one waterproof notebook.", doneOn: "2025-05-18", startDay: "2025-05-09", endDay: "2025-05-18", sort: 0 },
  { key: "bridges", title: "Sketch every bridge in the city", description: "One evening each. Every one drawn fills the bar.", sort: 1 },
  { key: "balloon", title: "Go up in a hot-air balloon", sort: 2 },
  { key: "cave", title: "Sleep a night in a cave", sort: 3 },
] as const;

/** The bridges under their entry: each one sketched fills the bar. */
export const SEED_BRIDGES = ["The Chain Bridge", "Penny Footbridge", "The Old Aqueduct", "Railway Viaduct", "The Swing Bridge", "Millrace Planks"];

export const SEED_LEAVE = { start: "2025-05-09", end: "2025-05-18", reason: "Ferry-hopping round Greece", fun: "ferry" };

export interface SeedSession {
  title: string;
  minutes: number;
  details: string;
  substeps: string[];
  effects?: Effect[];
}

const session = (title: string, substeps: string[], effects: Effect[] = []): SeedSession => ({
  title,
  minutes: 30,
  details: "Thirty minutes. Slow and clean beats fast and messy: tap your foot for anything with a strum.",
  substeps,
  effects,
});

const chord = (n = 1): Effect => ({ goalKey: "main.mind.ukulele.chords", units: n });
const song = (): Effect => ({ goalKey: "main.mind.ukulele.songs", units: 1 });

/** A month of ukulele. The songs are traditional. */
export const UKULELE_SESSIONS: SeedSession[] = [
  session("Tune it, hold it, and C major", ["Tune to G C E A", "C major: four strums a bar, five minutes"], [chord()]),
  session("A minor, and C to Am changes", ["A minor, every string ringing", "One-minute changes, C to Am: count them"], [chord()]),
  session("F major", ["F major, every string ringing", "One-minute changes, Am to F"], [chord()]),
  session("G major", ["G major (the triangle)", "One-minute changes, C to G"], [chord()]),
  session("The strum: down, down-up, up-down-up", ["On muted strings first", "Over C, Am, F, G"]),
  session("Song 1: Row, Row, Row Your Boat", ["One chord, sung in a round if anyone will join"], [song()]),
  session("G7 and D minor", ["G7", "D minor", "One-minute changes between them"], [chord(2)]),
  session("Song 2: Oh! Susanna, slowly", ["C, F, G7", "Once through, one strum a chord"]),
  session("Oh! Susanna, at speed", ["Start to finish twice without stopping"], [song()]),
  session("Fingerpicking: thumb, one, two", ["The pattern on C", "The pattern on Am and F"]),
  session("Song 3: Greensleeves, the tune", ["The first half, one note at a time", "The second half"]),
  session("Greensleeves, with the chords under it", ["Am, G, F, E7", "Start to finish"], [song(), chord()]),
  session("A major, and what is left", ["A major", "Your slowest change, twenty times"], [chord()]),
  session("Song 4: The Water Is Wide", ["C, F, Am, G7", "Quietly"], [song()]),
  session("Song 5: Scarborough Fair", ["Am, G, C, D", "Three beats to the bar"], [song()]),
  session("Record all five, and listen", ["Start to finish, no stopping", "Note the worst change"]),
  session("Song 6: one you choose", ["Something you love with four chords in it"], [song()]),
  session("The birthday song, played for your aunt", ["Play and sing; record it"], [{ goalKey: "main.mind.ukulele.birthday", units: 1 }]),
];

export const SEED_CAMPAIGN: {
  goal: string;
  title: string;
  start: string;
  end: string;
  mode: CampaignMode;
  minutes: number;
  slot: DaySlot;
} = {
  goal: "main.mind.ukulele",
  title: `${OWNER.firstName} and the ukulele`,
  start: PHASES.sprintFirst,
  end: PHASES.overflowLast,
  mode: "steady",
  minutes: 30,
  slot: "evening",
};
