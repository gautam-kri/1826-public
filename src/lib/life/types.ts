/**
 * Shapes the tabs hand to their client components. Plain data only, so
 * this file is safe to import from the browser.
 */

export interface TaskTargetView {
  label: string;
  unit?: string;
  max?: number;
  min?: number;
}

export interface TodayTask {
  id: string;
  source: "routine" | "desk" | "campaign" | "manual" | "butler";
  title: string;
  details: string | null;
  substeps: string[];
  startMin: number | null;
  minutes: number;
  xp: number;
  kind: "task" | "target" | "score";
  target: TaskTargetView | null;
  value: number | null;
  done: boolean;
  crit: boolean;
  goal: {
    /** "Body · Workout". */
    path: string;
    rootTitle: string;
    skill: string | null;
    /** Percentage points this task adds (or added) to its goal and to its top-level goal. */
    goalPct: number;
    rootPct: number;
    /** Where the top-level goal stands, 0 to 1. */
    rootProgress: number;
  } | null;
  /** His own: he may remove it. */
  removable: boolean;
  carriedFrom: string | null;
}

export interface TodayGame {
  rating: number;
  liveRating: number;
  tierName: string;
  tierColour: string;
  placementLeft: number;
  streak: number;
  level: number;
  levelInto: number;
  levelSpan: number;
  totalXp: number;
  /** XP today's chest holds when the day passes 85%. */
  chest: number;
}

export interface GoalOptionView {
  id: string;
  path: string;
  unit: string | null;
}

export interface TodayData {
  day: string;
  dayIndex: number;
  dayLabel: string;
  planLabel: string;
  leaveReason: string | null;
  /** The leave is sick: a cold, a bad back, recovery (yellow, not pink). */
  sick: boolean;
  wakeMin: number;
  sleepMin: number;
  tasks: TodayTask[];
  deferred: Array<{ title: string; minutes: number }>;
  quote: string | null;
  game: TodayGame;
  /** Your recent average by this time of day, 0 to 1. */
  ghost: number | null;
  soundOn: boolean;
  tomorrow: Array<{ title: string; startMin: number | null; minutes: number }>;
  /** What the preview under the list shows: tomorrow, or the game's first day from the warm-up. */
  previewLabel: string;
  /** The warm-up: its one list, ticked so far; null otherwise. */
  preseason: { done: number; total: number } | null;
  goals: GoalOptionView[];
  funTodo: Array<{ id: string; title: string }>;
  campaigns: Array<{ id: string; title: string; goal: string; until: string | null; session: number; of: number }>;
}
