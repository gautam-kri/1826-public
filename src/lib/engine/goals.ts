import type { GoalCategory, GoalModel } from "@/lib/db/types";

/**
 * How full every goal's bar is. The bars are worked out here, never by
 * the model: the model only says how much a task is worth (minutes, units,
 * counters), and these functions turn that into progress.
 *
 * - checklist: the weighted average of its children.
 * - count: units done over the target (episodes, trips, calls).
 * - metric: where a reading sits between its start and target (a rating, a speed).
 * - effort: open-ended work with diminishing returns: it fills toward 95%
 *   and slows as it gets there; only marking it done reaches 100%.
 * - meter: a career meter's points over its target.
 * - fun: the Fun tab's completion.
 * - done: nothing until it is marked done (with a little credit for effort,
 *   capped well short of the finish, when it has an estimate of hours).
 */

export interface GoalNode {
  id: string;
  key: string | null;
  parentId: string | null;
  category: GoalCategory;
  title: string;
  model: GoalModel;
  unit: string | null;
  startValue: number | null;
  targetValue: number | null;
  currentValue: number | null;
  estHours: number | null;
  weight: number;
  status: "active" | "reserve" | "paused" | "done";
  doneAt: string | null;
  meta: Record<string, unknown>;
  sort: number;
}

/** What the ticks added up to for one goal. */
export interface GoalTotals {
  minutes: number;
  units: number;
  /** The latest reading, for a metric. */
  value: number | null;
}

/** The Desk plan's counters: sums, and the best value seen (a drill score). */
export type Counters = Record<string, { sum: number; max: number }>;

export interface ProgressInputs {
  totals: Map<string, GoalTotals>;
  counters: Counters;
  /** The Fun tab's completion, 0 to 1. */
  fun: number;
  /** Continents the finished Fun things name (engine/continents.ts): a goal with that `meta.continent` is done. */
  continents?: ReadonlySet<string>;
}

/** Effort never fills past this on its own. */
export const EFFORT_CAP = 0.95;
/** A "done" goal's effort credit stops here; ticking it off does the rest. */
export const DONE_EFFORT_CAP = 0.6;

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/** Diminishing returns: 90% of the cap at the estimated hours, never the cap itself. */
export function effortFill(hours: number, estHours: number, cap = EFFORT_CAP): number {
  if (hours <= 0 || estHours <= 0) return 0;
  return Math.min(cap, cap * (1 - Math.exp((-2.3 * hours) / estHours)));
}

// ---- The career meters ---------------------------------------------------------

type Component =
  | { label: string; points: number; kind: "check"; counter: string }
  | { label: string; points: number; kind: "atLeast"; counter: string; min: number }
  | { label: string; points: number; kind: "ratio"; counter: string; of: number; use?: "sum" | "max" }
  | { label: string; points: number; kind: "pair"; a: [string, number]; b: [string, number] };

/**
 * The meters of the Desk plan: each adds up to 100 points. A check is all or
 * nothing; a ratio fills with its counter; a pair averages two ratios (the
 * course's lectures and its exercise sheets).
 */
export const DESK_METERS: Record<"portfolio" | "readiness" | "pipeline", { title: string; components: Component[] }> = {
  portfolio: {
    title: "Portfolio Strength",
    components: [
      { label: "One-page portfolio, out", points: 15, kind: "check", counter: "portfolio_sheet" },
      { label: "Field atlas online, a clean copy", points: 20, kind: "check", counter: "atlas_public" },
      { label: "Field atlas scans uploaded", points: 10, kind: "check", counter: "field_atlas_shipped" },
      { label: "Footpath survey published", points: 10, kind: "check", counter: "project1_shipped" },
      { label: "Website rebuilt around the maps", points: 10, kind: "check", counter: "website_rebuilt" },
      { label: "League 1200 or better", points: 15, kind: "atLeast", counter: "league_rating", min: 1200 },
      { label: "The Mathematics of Maps completed", points: 10, kind: "ratio", counter: "course_lectures", of: 34 },
      { label: "Mental maths 45 or better", points: 5, kind: "atLeast", counter: "drill_best", min: 45 },
      { label: "Seventy copy studies", points: 5, kind: "ratio", counter: "map_studies", of: 70 },
    ],
  },
  readiness: {
    title: "Interview Readiness",
    components: [
      { label: "The course completed with all 11 exercise sheets", points: 20, kind: "pair", a: ["course_lectures", 34], b: ["practice_sets", 11] },
      { label: "Casebook chapters 2 and 4 completed", points: 15, kind: "pair", a: ["casebook_ch2", 6], b: ["casebook_ch4", 6] },
      { label: "Logged problems: 1 point per 20, cap 300", points: 15, kind: "ratio", counter: "problems", of: 300 },
      { label: "Mental maths: 15 × (score / 50)", points: 15, kind: "ratio", counter: "drill_best", of: 50, use: "max" },
      { label: "Mock interviews: 1.5 points each, cap 10", points: 15, kind: "ratio", counter: "mocks", of: 10 },
      { label: "Printing basics completed", points: 10, kind: "check", counter: "print_basics" },
      { label: "League sheets accepted: 1 point per 20, cap 200", points: 10, kind: "ratio", counter: "league_solved", of: 200 },
    ],
  },
  pipeline: {
    title: "Pipeline",
    components: [
      { label: "Applications: 50 × (count / 200)", points: 50, kind: "ratio", counter: "applications", of: 200 },
      { label: "Letters to studios: 20 × (count / 150)", points: 20, kind: "ratio", counter: "cold_emails", of: 150 },
      { label: "Live conversations: 5 points each, cap 6", points: 30, kind: "ratio", counter: "conversations", of: 6 },
    ],
  },
};

export type MeterKey = keyof typeof DESK_METERS;

const counterOf = (counters: Counters, name: string, use: "sum" | "max" = "sum") =>
  counters[name] ? (use === "max" ? counters[name].max : counters[name].sum) : 0;

/** A meter's points, out of 100, and each component's share. */
export function meterPoints(meter: MeterKey, counters: Counters): { points: number; parts: Array<{ label: string; points: number; max: number }> } {
  const parts = DESK_METERS[meter].components.map((c) => {
    let fill = 0;
    if (c.kind === "check") fill = counterOf(counters, c.counter) > 0 ? 1 : 0;
    else if (c.kind === "atLeast") fill = counterOf(counters, c.counter, "max") >= c.min ? 1 : 0;
    else if (c.kind === "ratio") fill = clamp01(counterOf(counters, c.counter, c.use) / c.of);
    else fill = (clamp01(counterOf(counters, c.a[0]) / c.a[1]) + clamp01(counterOf(counters, c.b[0]) / c.b[1])) / 2;
    return { label: c.label, points: Math.round(c.points * fill * 10) / 10, max: c.points };
  });
  return { points: Math.round(parts.reduce((sum, p) => sum + p.points, 0) * 10) / 10, parts };
}

// ---- Progress ----------------------------------------------------------------------

const ZERO: GoalTotals = { minutes: 0, units: 0, value: null };

export interface Tree {
  byId: Map<string, GoalNode>;
  children: Map<string | null, GoalNode[]>;
}

export function buildTree(nodes: GoalNode[]): Tree {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const children = new Map<string | null, GoalNode[]>();
  for (const n of nodes) {
    const parent = n.parentId && byId.has(n.parentId) ? n.parentId : null;
    const list = children.get(parent) ?? [];
    list.push(n);
    children.set(parent, list);
  }
  for (const list of children.values()) list.sort((a, b) => a.sort - b.sort || a.title.localeCompare(b.title));
  return { byId, children };
}

/** Every goal's progress, 0 to 1, worked out from the leaves up. */
export function computeProgress(tree: Tree, inputs: ProgressInputs): Map<string, number> {
  const out = new Map<string, number>();

  const visit = (node: GoalNode): number => {
    const cached = out.get(node.id);
    if (cached !== undefined) return cached;

    const totals = inputs.totals.get(node.id) ?? ZERO;
    const kids = tree.children.get(node.id) ?? [];
    let p = 0;

    const continent = typeof node.meta.continent === "string" ? node.meta.continent : null;
    if (node.doneAt || node.status === "done" || (continent !== null && inputs.continents?.has(continent))) {
      p = 1;
    } else {
      switch (node.model) {
        case "checklist": {
          if (kids.length === 0) {
            p = node.estHours ? effortFill(totals.minutes / 60, node.estHours, DONE_EFFORT_CAP) : 0;
            break;
          }
          const weight = kids.reduce((sum, k) => sum + k.weight, 0);
          p = weight > 0 ? kids.reduce((sum, k) => sum + k.weight * visit(k), 0) / weight : 0;
          break;
        }
        case "count": {
          const target = node.targetValue ?? 0;
          const counted = target > 0 ? clamp01(((node.currentValue ?? 0) + totals.units) / target) : 0;
          // A one-off milestone (target 1) creeps up with the time put into it, but only he can finish it.
          const worked = target <= 1 && node.estHours ? effortFill(totals.minutes / 60, node.estHours, DONE_EFFORT_CAP) : 0;
          p = Math.max(counted, worked);
          break;
        }
        case "metric": {
          const reading = totals.value ?? node.currentValue;
          const start = node.startValue;
          const target = node.targetValue;
          p =
            reading === null || start === null || target === null || target === start
              ? 0
              : clamp01((reading - start) / (target - start));
          break;
        }
        case "effort":
          p = effortFill(totals.minutes / 60 + (node.currentValue ?? 0), node.estHours ?? 100);
          break;
        case "meter": {
          const meter = node.meta.meter as MeterKey | undefined;
          const target = node.targetValue ?? 100;
          p = meter && DESK_METERS[meter] ? clamp01(meterPoints(meter, inputs.counters).points / target) : 0;
          break;
        }
        case "fun":
          p = clamp01(inputs.fun);
          break;
        case "done":
          p = node.estHours ? effortFill(totals.minutes / 60, node.estHours, DONE_EFFORT_CAP) : 0;
          break;
      }
    }

    out.set(node.id, p);
    return p;
  };

  for (const node of tree.byId.values()) visit(node);
  return out;
}

/** A goal and every goal above it, nearest first. */
export function ancestry(tree: Tree, id: string): GoalNode[] {
  const out: GoalNode[] = [];
  let node = tree.byId.get(id);
  const seen = new Set<string>();
  while (node && !seen.has(node.id)) {
    out.push(node);
    seen.add(node.id);
    node = node.parentId ? tree.byId.get(node.parentId) : undefined;
  }
  return out;
}

/** The top-level goal a goal belongs to. */
export function rootOf(tree: Tree, id: string): GoalNode | undefined {
  const chain = ancestry(tree, id);
  return chain[chain.length - 1];
}

// ---- What a task is worth --------------------------------------------------------

/** What ticking a task does: time and units toward a goal, or a Desk plan counter. */
export interface Effect {
  goalId?: string;
  goalKey?: string;
  minutes?: number;
  units?: number;
  /** A reading, for a metric goal (a rating). */
  value?: number;
  counter?: string;
  amount?: number;
  /** The counter takes the number he enters (a drill score). */
  fromValue?: boolean;
}

/** Inputs with some effects added, as if those tasks had been ticked. */
export function withEffects(
  tree: Tree,
  inputs: ProgressInputs,
  effects: Effect[],
  keyToId: Map<string, string>,
  value: number | null = null,
): ProgressInputs {
  const totals = new Map(inputs.totals);
  const counters: Counters = { ...inputs.counters };
  for (const e of effects) {
    if (e.counter) {
      const amount = e.fromValue ? (value ?? 0) : (e.amount ?? 1);
      const prev = counters[e.counter] ?? { sum: 0, max: 0 };
      counters[e.counter] = { sum: prev.sum + amount, max: Math.max(prev.max, amount) };
      continue;
    }
    const id = e.goalId ?? (e.goalKey ? keyToId.get(e.goalKey) : undefined);
    if (!id || !tree.byId.has(id)) continue;
    const prev = totals.get(id) ?? ZERO;
    totals.set(id, {
      minutes: prev.minutes + (e.minutes ?? 0),
      units: prev.units + (e.units ?? 0),
      value: e.value ?? (e.fromValue && value !== null ? value : prev.value),
    });
  }
  return { ...inputs, totals, counters };
}

/**
 * How much a task moves its goal: percentage points of its top-level goal and
 * of the goal itself. Done tasks are measured by taking them away; open ones
 * by adding them. Near the end of an open-ended goal the same work is worth
 * less, which is the point.
 */
export function contribution(
  tree: Tree,
  inputs: ProgressInputs,
  progress: Map<string, number>,
  goalId: string,
  effects: Effect[],
  keyToId: Map<string, string>,
  done: boolean,
  value: number | null = null,
): { goal: number; root: number; rootId: string | null } {
  const root = rootOf(tree, goalId);
  if (!root || effects.length === 0) return { goal: 0, root: 0, rootId: root?.id ?? null };

  if (done) {
    const without = subtractEffects(tree, inputs, effects, keyToId);
    const before = computeProgress(tree, without);
    return {
      goal: (progress.get(goalId) ?? 0) - (before.get(goalId) ?? 0),
      root: (progress.get(root.id) ?? 0) - (before.get(root.id) ?? 0),
      rootId: root.id,
    };
  }
  const after = computeProgress(tree, withEffects(tree, inputs, effects, keyToId, value));
  return {
    goal: (after.get(goalId) ?? 0) - (progress.get(goalId) ?? 0),
    root: (after.get(root.id) ?? 0) - (progress.get(root.id) ?? 0),
    rootId: root.id,
  };
}

function subtractEffects(tree: Tree, inputs: ProgressInputs, effects: Effect[], keyToId: Map<string, string>): ProgressInputs {
  const negated: Effect[] = [];
  for (const e of effects) {
    if (e.counter) {
      // A best score cannot be taken back: one run more or less rarely moves it.
      if (e.fromValue) continue;
      negated.push({ counter: e.counter, amount: -(e.amount ?? 1) });
      continue;
    }
    negated.push({
      goalId: e.goalId,
      goalKey: e.goalKey,
      minutes: e.minutes ? -e.minutes : undefined,
      units: e.units ? -e.units : undefined,
    });
  }
  return withEffects(tree, inputs, negated, keyToId, null);
}

/**
 * Where the bar should be by now to be full by its end date, from when it
 * started: the elapsed share of the window.
 */
export function paceFraction(startMs: number, endMs: number, nowMs: number): number {
  if (endMs <= startMs) return 1;
  return clamp01((nowMs - startMs) / (endMs - startMs));
}

/** Minutes one unit of a watch-list title takes, by kind. */
export const UNIT_MINUTES_BY_KIND: Record<string, number> = { movie: 140, series: 45, animation: 24 };

/** Minutes one unit of a counted goal takes: an episode, a film, a song; null when nothing says. */
export function unitMinutes(node: GoalNode): number | null {
  if (typeof node.meta.unitMin === "number" && node.meta.unitMin > 0) return node.meta.unitMin;
  const byKind = UNIT_MINUTES_BY_KIND[String(node.meta.kind ?? "")];
  if (byKind) return byKind;
  if (node.estHours && node.targetValue && node.targetValue > 0) return (node.estHours * 60) / node.targetValue;
  return null;
}

/**
 * About how many minutes of work are left on a goal, for fitting it onto the
 * timeline: episodes left times an episode's length, hours left of an
 * estimate, or its parts added up. Null when nothing says.
 */
export function remainingMinutes(tree: Tree, inputs: ProgressInputs, progress: Map<string, number>, id: string): number | null {
  const node = tree.byId.get(id);
  if (!node) return null;
  if (node.doneAt || node.status === "done") return 0;
  const p = progress.get(id) ?? 0;
  const totals = inputs.totals.get(id) ?? ZERO;
  const byEstimate = node.estHours ? Math.max(0, Math.round(node.estHours * 60 * (1 - p))) : null;

  switch (node.model) {
    case "count": {
      const left = Math.max(0, (node.targetValue ?? 0) - (node.currentValue ?? 0) - totals.units);
      if (left === 0) return 0;
      // A one-off milestone: its estimate less the time already in it.
      if ((node.targetValue ?? 0) <= 1 && node.estHours) return Math.max(0, Math.round(node.estHours * 60 - totals.minutes));
      const per = unitMinutes(node);
      return per !== null ? Math.round(left * per) : byEstimate;
    }
    case "effort":
      return Math.max(0, Math.round((node.estHours ?? 100) * 60 - totals.minutes - (node.currentValue ?? 0) * 60));
    case "checklist": {
      const kids = tree.children.get(id) ?? [];
      if (kids.length === 0) return byEstimate;
      let sum = 0;
      let known = false;
      for (const k of kids) {
        const r = remainingMinutes(tree, inputs, progress, k.id);
        if (r !== null) {
          sum += r;
          known = true;
        }
      }
      return known ? sum : byEstimate;
    }
    case "fun":
      return null;
    default:
      return byEstimate;
  }
}
