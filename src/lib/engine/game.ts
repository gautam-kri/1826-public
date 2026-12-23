import { PHASES } from "@/config/owner";
import { addDays, type DayString } from "@/lib/engine/dates";

/**
 * The game: XP that only goes up, a rating that goes up and down like
 * an Elo rating, skills that level up, streaks, chests and
 * achievements. Everything here is worked out from the checklist itself, so
 * it cannot drift from what was actually ticked.
 */

/** One day's checklist, summed (the day_totals view, all skills together). */
export interface DayTotals {
  day: DayString;
  minutes: number;
  doneMinutes: number;
  /** XP earned by ticks, crits counted twice. */
  xp: number;
  n: number;
  nDone: number;
  /** Of those, routines (they count half toward the colour). */
  nRoutine: number;
  nRoutineDone: number;
  lastDoneAt: string | null;
  /** XP per skill. */
  skills: Record<string, number>;
}

/** The game (XP, the rating, streaks, achievements) starts here. Nothing ticked before it counts. */
export const GAME_START: DayString = PHASES.gameStart;
/**
 * The warm-up before it: no routine, one short list, on no clock. Those days
 * are blue whatever happens, and green once everything on the list is ticked.
 */
export const PRESEASON_START: DayString = PHASES.warmUpFirst;

export function inPreseason(day: DayString): boolean {
  return day >= PRESEASON_START && day < GAME_START;
}

/**
 * A colour he gives a day before the game. It wins over everything else for
 * that day; from the game's first day only the checklist decides.
 */
export type DayMark = "green" | "blue" | "red";

const MARK_CODE: Record<DayMark, string> = { green: "g", blue: "b", red: "r" };

/**
 * Green: everything ticked. Blue: at least half the tasks. Red: fewer. Pink
 * (leave). Sick: leave for a cold, a bad back, recovery, in its
 * own colour so a day lost to illness never reads as a holiday.
 */
export type DayColour = "green" | "blue" | "red" | "leave" | "sick" | "today" | "future";

/** Leave of either kind: neither counts nor breaks a streak. */
export const isLeaveColour = (c: DayColour | string): boolean => c === "leave" || c === "sick";
export type Grade = "S" | "A" | "B" | "C" | "D";

/** How much of a day's list was done, by time: a 3-hour block weighs more than a 5-minute one. */
export function completionOf(t: DayTotals | undefined): number | null {
  if (!t || t.n === 0) return null;
  if (t.minutes > 0) return Math.min(1, t.doneMinutes / t.minutes);
  return t.nDone / t.n;
}

/**
 * A routine counts for half a task toward a day's colour, so ticking
 * only the small daily things cannot make a day blue.
 */
export const ROUTINE_WEIGHT = 0.5;

export function taskWeight(source: string): number {
  return source === "routine" ? ROUTINE_WEIGHT : 1;
}

/** How much of the day's list was ticked, routines at half weight: the day's colour. */
export function countRatio(t: DayTotals | undefined): number | null {
  if (!t || t.n === 0) return null;
  const routine = t.nRoutine ?? 0;
  const routineDone = t.nRoutineDone ?? 0;
  const total = t.n - routine + routine * ROUTINE_WEIGHT;
  const done = t.nDone - routineDone + routineDone * ROUTINE_WEIGHT;
  return total > 0 ? done / total : null;
}

/** The same share for tasks in hand: the colour of the list on screen. */
export function tickedShare(tasks: Array<{ source: string; done: boolean }>): number {
  const total = tasks.reduce((s, t) => s + taskWeight(t.source), 0);
  if (total === 0) return 0;
  return tasks.filter((t) => t.done).reduce((s, t) => s + taskWeight(t.source), 0) / total;
}

/** The fewest more ticks that make the day blue, heaviest tasks first. */
export function ticksToBlue(tasks: Array<{ source: string; done: boolean }>): number {
  const total = tasks.reduce((s, t) => s + taskWeight(t.source), 0);
  let need = BLUE_AT * total - tasks.filter((t) => t.done).reduce((s, t) => s + taskWeight(t.source), 0);
  if (need <= 1e-9) return 0;
  let ticks = 0;
  for (const w of tasks.filter((t) => !t.done).map((t) => taskWeight(t.source)).sort((a, b) => b - a)) {
    need -= w;
    ticks += 1;
    if (need <= 1e-9) break;
  }
  return ticks;
}

/** Half the day's list ticked (routines at half weight) is a blue day; less is red; all of it green; leave is pink. */
export const BLUE_AT = 0.5;

/** Blue or green: a day that counts toward the streak. */
export const isGood = (c: DayColour): boolean => c === "blue" || c === "green";

/**
 * A square on the grid. A past day with nothing on its list counts as red:
 * there was nothing to show for it.
 */
export function dayColour(day: DayString, today: DayString, totals: DayTotals | undefined, onLeave: boolean): DayColour {
  if (day > today) return onLeave ? "leave" : "future";
  if (day === today) return onLeave ? "leave" : "today";
  if (onLeave) return "leave";
  const r = countRatio(totals) ?? 0;
  return r >= 1 ? "green" : r >= BLUE_AT ? "blue" : "red";
}

export function gradeOf(p: number): Grade {
  if (p >= 0.999) return "S";
  if (p >= 0.85) return "A";
  if (p >= 0.7) return "B";
  if (p >= BLUE_AT) return "C";
  return "D";
}

// ---- XP and levels -------------------------------------------------------------------

/** Ticking everything on the list. */
export const FULL_CLEAR_XP = 25;
/** Seven blue days in a row (the Desk plan's streak bonus). */
export const STREAK_XP = 100;
export const STREAK_EVERY = 7;
/** A chest opens on a day at or past this. */
export const CHEST_AT = 0.85;

/** A small stable hash, so a chest or a crit is the same however often it is asked about. */
export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** One tick in ten is a crit: double XP. Decided by the task's id, so ticking again cannot re-roll it. */
export function isCrit(taskId: string): boolean {
  return hash(`crit:${taskId}`) % 10 === 0;
}

/** The chest's XP for a day, 20 to 120. */
export function chestXp(day: DayString): number {
  return 20 + (hash(`chest:${day}`) % 101);
}

/** XP a task is worth: the Desk plan's own values for its tasks, otherwise about 10 an hour. */
export function taskXp(minutes: number, fixed?: number | null): number {
  if (fixed !== undefined && fixed !== null) return fixed;
  return Math.max(2, Math.min(40, Math.round(minutes / 6)));
}

/** Total XP to reach a level: quick at first, a grind later. */
export function xpForLevel(level: number): number {
  return level <= 1 ? 0 : Math.ceil(25 * Math.pow(level - 1, 2.2));
}

export function levelFromXp(xp: number): { level: number; into: number; span: number } {
  let level = 1;
  while (xpForLevel(level + 1) <= xp) level += 1;
  const floor = xpForLevel(level);
  return { level, into: xp - floor, span: xpForLevel(level + 1) - floor };
}

/** What a level makes you, on Earth: a title to grow out of. */
export const LEVEL_TITLES = [
  { from: 1, title: "NPC" },
  { from: 3, title: "Background character" },
  { from: 6, title: "Side character" },
  { from: 10, title: "Main character" },
  { from: 15, title: "Protagonist" },
  { from: 25, title: "Final boss" },
  { from: 40, title: "Legend" },
  { from: 60, title: "Myth" },
] as const;

export function levelTitle(level: number): { title: string; next: { from: number; title: string } | null } {
  let title: string = LEVEL_TITLES[0].title;
  for (const t of LEVEL_TITLES) if (level >= t.from) title = t.title;
  const next = LEVEL_TITLES.find((t) => t.from > level) ?? null;
  return { title, next };
}

/** Levels he can promise himself something for: after the Desk ranks have given out theirs. */
export const LIFE_REWARD_LEVELS = [30, 32, 34, 36, 38, 40, 48, 50] as const;

/** RuneScape's curve, a tenth as steep: level 2 at 8 XP, 50 at about 10,000, 99 at 1.3 million. */
export function skillXpForLevel(level: number): number {
  let points = 0;
  for (let l = 1; l < level; l++) points += Math.floor(l + 300 * Math.pow(2, l / 7));
  return Math.floor(points / 40);
}

export function skillLevel(xp: number): { level: number; into: number; span: number } {
  let level = 1;
  while (level < 99 && skillXpForLevel(level + 1) <= xp) level += 1;
  const floor = skillXpForLevel(level);
  const next = level >= 99 ? floor : skillXpForLevel(level + 1);
  return { level, into: xp - floor, span: Math.max(1, next - floor) };
}

export const SKILLS = [
  { key: "desk", name: "Desk", from: "Career" },
  { key: "body", name: "Body", from: "Strong and rested" },
  { key: "mind", name: "Mind", from: "Curious mind" },
  { key: "presence", name: "Presence", from: "Work in public" },
  { key: "wander", name: "Wander", from: "Places" },
  { key: "kin", name: "Kin", from: "People" },
  { key: "vault", name: "Vault", from: "Goals in reserve" },
] as const;

export type SkillKey = (typeof SKILLS)[number]["key"];

/** The Desk plan's levels, by Desk XP. */
export const DESK_RANKS = [
  { level: 1, name: "Visitor", xp: 0 },
  { level: 2, name: "Tracer", xp: 500 },
  { level: 3, name: "Draughtsman", xp: 1500 },
  { level: 4, name: "Junior Cartographer", xp: 3000 },
  { level: 5, name: "Cartographer", xp: 5000 },
  { level: 6, name: "Senior Cartographer", xp: 7500 },
  { level: 7, name: "Chief", xp: 10500 },
  { level: 8, name: "Master of Maps", xp: 14000 },
] as const;

export function deskRank(xp: number) {
  let rank: (typeof DESK_RANKS)[number] = DESK_RANKS[0];
  for (const r of DESK_RANKS) if (xp >= r.xp) rank = r;
  const next = DESK_RANKS.find((r) => r.xp > xp) ?? null;
  return { ...rank, next };
}

// ---- The rating ---------------------------------------------------------------------

export const RATING_START = 1000;
export const PLACEMENT_DAYS = 5;

/**
 * What a day at this rating is expected to score. At 1000 half the list is
 * par; every 100 points expects 5% more, up to 95% from 1900. Climbing means
 * keeping it up, exactly as in chess.
 */
export function expectedScore(rating: number): number {
  return Math.max(0.5, Math.min(0.95, 0.5 + (rating - RATING_START) / 2000));
}

export function ratingDelta(rating: number, score: number, placement: boolean): number {
  const k = placement ? 64 : 40;
  return Math.round(k * (score - expectedScore(rating)));
}

export const TIERS = [
  { name: "Novice", min: -Infinity, colour: "#7B8390" },
  { name: "Class E", min: 1000, colour: "#8A8F98" },
  { name: "Class D", min: 1200, colour: "#6FA88F" },
  { name: "Class C", min: 1400, colour: "#6E8DB5" },
  { name: "Class B", min: 1600, colour: "#8F7BC8" },
  { name: "Class A", min: 1800, colour: "#B48AA8" },
  { name: "Expert", min: 2000, colour: "#C9A25E" },
  { name: "Master", min: 2200, colour: "#E0C27A" },
] as const;

export function tierOf(rating: number) {
  let tier: (typeof TIERS)[number] = TIERS[0];
  for (const t of TIERS) if (rating >= t.min) tier = t;
  const next = TIERS.find((t) => t.min > rating) ?? null;
  return { ...tier, next };
}

// ---- The whole history -------------------------------------------------------------

export interface DayResult {
  day: DayString;
  /** Done by time: the day's percent, its grade and the rating's score. */
  completion: number;
  /** Done by count of tasks: the day's colour. */
  ratio: number;
  grade: Grade;
  colour: DayColour;
  xp: number;
  bonus: { fullClear: number; chest: number; streak: number };
  ratingBefore: number;
  ratingAfter: number;
  placement: boolean;
}

export interface History {
  days: DayResult[];
  rating: number;
  /** Rating counting today so far (provisional). */
  liveRating: number;
  peakRating: number;
  placementLeft: number;
  streak: number;
  longestStreak: number;
  xpFromDays: number;
  sDays: number;
  blueDays: number;
  redDays: number;
  bestDayXp: number;
  skillXp: Record<string, number>;
  /** Red days in a row up to yesterday. */
  redRun: number;
  /**
   * Two red days in a row or more: today is a minimum day (the Desk plan's
   * stop-loss), until a blue day breaks the run.
   */
  stopLoss: boolean;
}

/**
 * Plays the days from the game's first (or the first day with a
 * checklist after it) up to today: rating, streaks, chests, full
 * clears. A day with no list after that counts as zero (the list is laid out
 * every morning whether or not the app is opened); leave neither counts nor
 * breaks a streak.
 */
export function playHistory(input: {
  totals: Map<DayString, DayTotals>;
  leave: Set<DayString>;
  /** Of the leave, the sick days: the same rules, their own colour. */
  sick?: Set<DayString>;
  firstDay: DayString | null;
  today: DayString;
}): History {
  const { totals, leave, firstDay, today } = input;
  const sick = input.sick ?? new Set<DayString>();
  const days: DayResult[] = [];
  const skillXp: Record<string, number> = {};
  let rating = RATING_START;
  let liveRating = RATING_START;
  let peak = RATING_START;
  let counted = 0;
  let streak = 0;
  let longest = 0;
  let xpFromDays = 0;
  let sDays = 0;
  let blue = 0;
  let red = 0;
  let best = 0;
  let redRun = 0;

  // Nothing before the game's first day counts toward it.
  const start = firstDay && firstDay < GAME_START ? GAME_START : firstDay;
  if (start) {
    for (let day = start; day <= today; day = addDays(day, 1)) {
      const t = totals.get(day);
      for (const [skill, xp] of Object.entries(t?.skills ?? {})) skillXp[skill] = (skillXp[skill] ?? 0) + xp;
      const isToday = day === today;
      if (leave.has(day)) {
        days.push({
          day,
          completion: completionOf(t) ?? 0,
          ratio: countRatio(t) ?? 0,
          grade: "C",
          colour: sick.has(day) ? "sick" : "leave",
          xp: t?.xp ?? 0,
          bonus: { fullClear: 0, chest: 0, streak: 0 },
          ratingBefore: rating,
          ratingAfter: rating,
          placement: false,
        });
        xpFromDays += t?.xp ?? 0;
        continue;
      }

      const p = completionOf(t) ?? 0;
      const ratio = countRatio(t) ?? 0;
      const placement = counted < PLACEMENT_DAYS;
      const delta = ratingDelta(rating, p, placement);
      const isGreen = ratio >= 1 && (t?.n ?? 0) > 0;
      const fullClear = isGreen ? FULL_CLEAR_XP : 0;
      const chest = p >= CHEST_AT ? chestXp(day) : 0;
      const isBlue = ratio >= BLUE_AT;

      let streakBonus = 0;
      if (isBlue) {
        streak += 1;
        if (streak % STREAK_EVERY === 0) streakBonus = STREAK_XP;
      } else if (!isToday) {
        streak = 0;
      }
      longest = Math.max(longest, streak);

      const dayXp = (t?.xp ?? 0) + fullClear + chest + streakBonus;
      xpFromDays += dayXp;
      best = Math.max(best, dayXp);

      const result: DayResult = {
        day,
        completion: p,
        ratio,
        // S is for a day with every task ticked.
        grade: isGreen ? "S" : gradeOf(Math.min(p, 0.998)),
        colour: isToday ? "today" : isGreen ? "green" : isBlue ? "blue" : "red",
        xp: dayXp,
        bonus: { fullClear, chest, streak: streakBonus },
        ratingBefore: rating,
        ratingAfter: rating + delta,
        placement,
      };
      days.push(result);

      if (isToday) {
        liveRating = rating + delta;
      } else {
        rating += delta;
        liveRating = rating;
        peak = Math.max(peak, rating);
        counted += 1;
        if (isGreen) sDays += 1;
        if (isBlue) {
          blue += 1;
          redRun = 0;
        } else {
          red += 1;
          redRun += 1;
        }
      }
    }
  }

  return {
    days,
    rating,
    liveRating,
    peakRating: peak,
    placementLeft: Math.max(0, PLACEMENT_DAYS - counted),
    streak,
    longestStreak: longest,
    xpFromDays,
    sDays,
    blueDays: blue,
    redDays: red,
    bestDayXp: best,
    skillXp,
    redRun,
    stopLoss: redRun >= 2,
  };
}

// ---- Achievements --------------------------------------------------------------------

export interface AchievementContext {
  history: History;
  level: number;
  counters: Record<string, { sum: number; max: number }>;
  funDone: number;
  classicsDone: number;
  /** Ticked tasks per goal key. */
  goalTicks: Record<string, number>;
  leaves: number;
  anyTick: boolean;
  earlyClear: boolean;
}

export interface Achievement {
  key: string;
  title: string;
  description: string;
  xp: number;
  /** Desk achievements also count toward the Desk rank. */
  desk?: boolean;
  /** Shown as ??? until earned. */
  hidden?: boolean;
  earned: (ctx: AchievementContext) => boolean;
}

const sum = (ctx: AchievementContext, counter: string) => ctx.counters[counter]?.sum ?? 0;
const best = (ctx: AchievementContext, counter: string) => ctx.counters[counter]?.max ?? 0;

export const ACHIEVEMENTS: Achievement[] = [
  { key: "first_tick", title: "First blood", description: "Tick your first task.", xp: 10, earned: (c) => c.anyTick },
  { key: "first_clear", title: "Flawless", description: "Finish a whole day's list.", xp: 50, earned: (c) => c.history.sDays >= 1 },
  { key: "clears_10", title: "Perfectionist", description: "Ten flawless days.", xp: 200, earned: (c) => c.history.sDays >= 10 },
  { key: "streak_3", title: "Warming up", description: "Three blue days in a row.", xp: 30, earned: (c) => c.history.longestStreak >= 3 },
  { key: "streak_7", title: "Locked in", description: "Seven blue days in a row.", xp: 100, earned: (c) => c.history.longestStreak >= 7 },
  { key: "streak_30", title: "Iron will", description: "Thirty blue days in a row.", xp: 500, earned: (c) => c.history.longestStreak >= 30 },
  { key: "streak_100", title: "Unbreakable", description: "A hundred blue days in a row.", xp: 2000, earned: (c) => c.history.longestStreak >= 100 },
  {
    key: "comeback",
    title: "Comeback",
    description: "A blue day straight after two red ones.",
    xp: 50,
    hidden: true,
    earned: (c) => {
      const d = c.history.days.filter((x) => !isLeaveColour(x.colour) && x.colour !== "today");
      return d.some((x, i) => i >= 2 && isGood(x.colour) && d[i - 1].colour === "red" && d[i - 2].colour === "red");
    },
  },
  { key: "early_clear", title: "Early bird", description: "Clear the whole list before 18:00.", xp: 100, hidden: true, earned: (c) => c.earlyClear },
  { key: "class_d", title: "Class D", description: "Reach a rating of 1200.", xp: 100, earned: (c) => c.history.peakRating >= 1200 },
  { key: "class_c", title: "Class C", description: "Reach a rating of 1400.", xp: 200, earned: (c) => c.history.peakRating >= 1400 },
  { key: "class_b", title: "Class B", description: "Reach a rating of 1600.", xp: 400, earned: (c) => c.history.peakRating >= 1600 },
  { key: "class_a", title: "Class A", description: "Reach a rating of 1800.", xp: 800, earned: (c) => c.history.peakRating >= 1800 },
  { key: "expert", title: "Expert", description: "Reach a rating of 2000, where the game stops being generous.", xp: 2000, earned: (c) => c.history.peakRating >= 2000 },
  { key: "level_10", title: "Double digits", description: "Reach level 10.", xp: 100, earned: (c) => c.level >= 10 },
  { key: "level_25", title: "Quarter century", description: "Reach level 25.", xp: 500, earned: (c) => c.level >= 25 },
  { key: "level_50", title: "Half way to legend", description: "Reach level 50.", xp: 2500, earned: (c) => c.level >= 50 },
  // The Desk plan's achievements, at its own XP.
  { key: "course", title: "All 34 lectures", description: "The Mathematics of Maps, every lecture done.", xp: 300, desk: true, earned: (c) => sum(c, "course_lectures") >= 34 },
  { key: "field_atlas", title: "On the shelf", description: "The field atlas, uploaded for anyone to read.", xp: 250, desk: true, earned: (c) => sum(c, "field_atlas_shipped") > 0 },
  { key: "atlas_public", title: "Show your work", description: "A clean copy of the atlas, drafts and all.", xp: 250, desk: true, earned: (c) => sum(c, "atlas_public") > 0 },
  { key: "portfolio_v1", title: "Portfolio reviewed", description: "Portfolio, version 1, sent to two reviewers.", xp: 150, desk: true, earned: (c) => sum(c, "portfolio_v1") > 0 },
  { key: "website", title: "Website rebuilt", description: "The first screen is a map.", xp: 100, desk: true, earned: (c) => sum(c, "website_rebuilt") > 0 },
  { key: "league_first", title: "Accepted", description: "Your first accepted sheet in the Contour League.", xp: 50, desk: true, earned: (c) => sum(c, "league_solved") >= 1 },
  { key: "league_100", title: "A hundred accepted", description: "A hundred League sheets accepted.", xp: 200, desk: true, earned: (c) => sum(c, "league_solved") >= 100 },
  { key: "league_1200", title: "League: Walker", description: "A League rating of 1200.", xp: 300, desk: true, earned: (c) => best(c, "league_rating") >= 1200 },
  { key: "league_1400", title: "League: Pathfinder", description: "A League rating of 1400.", xp: 400, desk: true, earned: (c) => best(c, "league_rating") >= 1400 },
  { key: "league_1600", title: "League: Navigator", description: "A League rating of 1600, the goal.", xp: 1000, desk: true, earned: (c) => best(c, "league_rating") >= 1600 },
  { key: "apps_64", title: "64 applications", description: "Sixty-four applications out.", xp: 250, desk: true, earned: (c) => sum(c, "applications") >= 64 },
  { key: "drill_40", title: "Mental maths 40", description: "A timed drill of 40.", xp: 100, desk: true, earned: (c) => best(c, "drill_best") >= 40 },
  { key: "drill_50", title: "Mental maths 50", description: "A timed drill of 50.", xp: 150, desk: true, earned: (c) => best(c, "drill_best") >= 50 },
  { key: "first_commission", title: "First commission", description: "The first money earned from a map.", xp: 200, desk: true, earned: (c) => sum(c, "first_commission") > 0 },
  { key: "first_interview", title: "First interview", description: "Your first interview.", xp: 300, desk: true, earned: (c) => sum(c, "interviews") >= 1 },
  { key: "monthly_puzzle", title: "Listed by name", description: "Solve a Blind Contour monthly puzzle.", xp: 0, desk: true, earned: (c) => sum(c, "monthly_puzzle") > 0 },
  // The rest of life.
  { key: "fun_1", title: "Side quest complete", description: "Finish something on the Fun tab.", xp: 50, earned: (c) => c.funDone >= 1 },
  { key: "fun_10", title: "Main character", description: "Ten things done on the Fun tab.", xp: 300, earned: (c) => c.funDone >= 10 },
  { key: "fun_25", title: "Lore", description: "Twenty-five things done on the Fun tab.", xp: 1000, earned: (c) => c.funDone >= 25 },
  { key: "classics_1", title: "Opening credits", description: "Finish your first classic.", xp: 30, earned: (c) => c.classicsDone >= 1 },
  { key: "classics_10", title: "Reference machine", description: "Ten classics finished.", xp: 200, earned: (c) => c.classicsDone >= 10 },
  { key: "classics_50", title: "Walking library", description: "Fifty classics finished.", xp: 1000, earned: (c) => c.classicsDone >= 50 },
  { key: "calls_10", title: "Good nephew", description: "Ten calls to Aunt Wilhelmina.", xp: 100, earned: (c) => (c.goalTicks["main.kin.calls"] ?? 0) >= 10 },
  { key: "workouts_10", title: "Warmed up", description: "Ten workouts.", xp: 50, earned: (c) => (c.goalTicks["main.body.workout"] ?? 0) >= 10 },
  { key: "workouts_100", title: "Built to last", description: "A hundred workouts.", xp: 500, earned: (c) => (c.goalTicks["main.body.workout"] ?? 0) >= 100 },
  { key: "leave", title: "Leave granted", description: "Take your first leave. Butler had opinions.", xp: 20, hidden: true, earned: (c) => c.leaves >= 1 },
];

export function earnedAchievements(ctx: AchievementContext): Achievement[] {
  return ACHIEVEMENTS.filter((a) => a.earned(ctx));
}

// ---- The ghost ---------------------------------------------------------------------------

/**
 * Your ghost: how much of the list you had done by this time of day, on
 * average, over recent days. Today is a race against it.
 */
export function ghostAt(nowMin: number, recent: Array<Array<{ minutes: number; doneMin: number | null }>>): number | null {
  const shares = recent
    .map((tasks) => {
      const total = tasks.reduce((s, t) => s + Math.max(1, t.minutes), 0);
      if (total === 0) return null;
      const done = tasks.reduce((s, t) => s + (t.doneMin !== null && t.doneMin <= nowMin ? Math.max(1, t.minutes) : 0), 0);
      return done / total;
    })
    .filter((x): x is number => x !== null);
  if (shares.length === 0) return null;
  return shares.reduce((s, x) => s + x, 0) / shares.length;
}

// ---- The grid ---------------------------------------------------------------------------

/**
 * The 1826 squares as one character each: g green, b blue, r red, p leave,
 * t today, f to come, q leave to come, m sick, n sick to come. With
 * each past day's completion in percent (-1 where there was no list). A
 * sick day is sick whenever it falls. Before the game, a day he gave a
 * colour has it (`marked`); the pre-season's days are blue, or green once its
 * list is done (`preseasonDone`); the rest are red.
 */
export function gridCodes(
  start: DayString,
  total: number,
  today: DayString,
  results: Map<DayString, DayResult>,
  leave: Set<DayString>,
  before: { preseasonDone?: boolean; marked?: Map<DayString, DayMark>; sick?: Set<DayString> } = {},
): { codes: string; percents: number[] } {
  let codes = "";
  const percents: number[] = [];
  const sick = before.sick ?? new Set<DayString>();
  let day = start;
  for (let i = 0; i < total; i++) {
    const r = results.get(day);
    const mark = day < GAME_START ? before.marked?.get(day) : undefined;
    if (day > today) codes += sick.has(day) ? "n" : leave.has(day) ? "q" : "f";
    else if (sick.has(day)) codes += "m";
    else if (day === today) codes += leave.has(day) ? "p" : "t";
    else if (mark) codes += MARK_CODE[mark];
    else if (leave.has(day)) codes += "p";
    else if (inPreseason(day)) codes += before.preseasonDone ? "g" : "b";
    else codes += r?.colour === "green" ? "g" : r?.colour === "blue" ? "b" : "r";
    percents.push(r && day <= today ? Math.round(r.completion * 100) : -1);
    day = addDays(day, 1);
  }
  return { codes, percents };
}

/** What a day before the game looks like (the Rank calendar): sick, else his own colour for it, else leave pink, the pre-season blue or green, earlier days red. */
export function beforeGameColour(
  day: DayString,
  leave: Set<DayString>,
  preseasonDone: boolean,
  marked?: Map<DayString, DayMark>,
  sick?: Set<DayString>,
): "green" | "blue" | "red" | "leave" | "sick" {
  if (sick?.has(day)) return "sick";
  const mark = marked?.get(day);
  if (mark) return mark;
  if (leave.has(day)) return "leave";
  if (inPreseason(day)) return preseasonDone ? "green" : "blue";
  return "red";
}
