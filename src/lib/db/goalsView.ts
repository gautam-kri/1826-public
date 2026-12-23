import "server-only";

import { PHASES } from "@/config/owner";
import type { LifeState } from "@/lib/db/life";
import { LAST_DATE } from "@/lib/constants";
import { localMidnight } from "@/lib/engine/dates";
import { DESK_METERS, meterPoints, paceFraction, remainingMinutes, rootOf, type GoalNode, type MeterKey } from "@/lib/engine/goals";
import { SKILL_BY_ROOT } from "@/lib/life/seed";

/**
 * The Goals tab's billboard: every goal with its bar, its measure in
 * words, its pace line, and its subgoals. Display only; the numbers come from
 * the engine.
 */

/** When the plan starts counting pace. */
const PACE_FROM = PHASES.warmUpFirst;

export interface GoalCardView {
  id: string;
  key: string | null;
  title: string;
  tagline: string | null;
  description: string | null;
  quote: string | null;
  category: "main" | "career" | "vault";
  skill: string | null;
  progress: number;
  /** Where the bar should be by now, if it has a deadline. */
  pace: number | null;
  measure: string;
  done: boolean;
  reserve: boolean;
  meter: { title: string; points: number; target: number; parts: Array<{ label: string; points: number; max: number }> } | null;
  children: GoalCardView[];
  childCount: number;
  meta: Record<string, unknown>;
  endDate: string | null;
  /** About how many minutes of work are left, for fitting it onto the timeline; null when nothing says. */
  remainingMin: number | null;
  /** It can be put on the timeline: not done, and not something the Fun tab or the Desk plan already drives. */
  canPlan: boolean;
}

function measureOf(node: GoalNode, life: LifeState, progress: number, childCount: number): string {
  const totals = life.inputs.totals.get(node.id);
  // Every continent: ticked by the Fun tab's trips, or by hand.
  if (typeof node.meta.continent === "string") return progress >= 1 ? "been there" : "not yet";
  const kids = life.tree.children.get(node.id) ?? [];
  if (kids.length > 0 && kids.every((k) => typeof k.meta.continent === "string")) {
    return `${kids.filter((k) => (life.progress.get(k.id) ?? 0) >= 1).length} of ${kids.length} continents`;
  }
  if (node.doneAt || node.status === "done") return "done";
  switch (node.model) {
    case "count": {
      const done = (node.currentValue ?? 0) + (totals?.units ?? 0);
      if ((node.targetValue ?? 0) <= 1) return done >= 1 ? "done" : "not yet";
      return `${Math.round(done * 10) / 10} of ${node.targetValue} ${node.unit ?? ""}`.trim();
    }
    case "metric": {
      const reading = totals?.value ?? node.currentValue;
      if (reading === null || node.startValue === null) return `set your current ${node.unit ?? "reading"} in Settings`;
      return `${reading} → ${node.targetValue} ${node.unit ?? ""}`.trim();
    }
    case "effort": {
      const hours = Math.round(((totals?.minutes ?? 0) / 60 + (node.currentValue ?? 0)) * 10) / 10;
      return `${hours} h in, of about ${node.estHours ?? "?"} h`;
    }
    case "fun":
      return `the Fun tab is ${Math.round(life.fun.completion * 100)}% maxed`;
    case "meter": {
      const m = node.meta.meter as MeterKey | undefined;
      if (!m || !DESK_METERS[m]) return "";
      return `${DESK_METERS[m].title}: ${meterPoints(m, life.inputs.counters).points} of ${node.targetValue ?? 100}`;
    }
    case "checklist":
      return childCount > 0 ? `${childCount} parts · ${Math.round(progress * 100)}%` : "";
    default:
      return "";
  }
}

/** The skill a goal trains: its top-level goal's. */
function skillOfRoot(life: LifeState, node: GoalNode): string | null {
  const rootKey = rootOf(life.tree, node.id)?.key ?? node.key;
  if (rootKey && SKILL_BY_ROOT[rootKey]) return SKILL_BY_ROOT[rootKey];
  return node.category === "career" ? "desk" : node.category === "vault" ? "vault" : null;
}

export function goalCard(life: LifeState, node: GoalNode, depth: number, nowMs: number): GoalCardView {
  const row = life.rows.find((r) => r.id === node.id);
  const kids = life.tree.children.get(node.id) ?? [];
  const progress = life.progress.get(node.id) ?? 0;
  const root = node.parentId ? null : node;
  const end = row?.end_date ?? (node.category === "main" && root ? LAST_DATE : null);
  // A goal with its own start (the League, from late July) is not behind for the weeks before it.
  const pace = end ? paceFraction(localMidnight(row?.start_date ?? PACE_FROM).getTime(), localMidnight(end).getTime(), nowMs) : null;
  const meterKey = node.model === "meter" ? (node.meta.meter as MeterKey | undefined) : undefined;
  const meter = meterKey && DESK_METERS[meterKey] ? { title: DESK_METERS[meterKey].title, target: node.targetValue ?? 100, ...meterPoints(meterKey, life.inputs.counters) } : null;
  return {
    id: node.id,
    key: node.key,
    title: node.title,
    tagline: row?.tagline ?? null,
    description: row?.description ?? null,
    quote: row?.quote ?? null,
    category: node.category,
    skill: skillOfRoot(life, node),
    progress,
    pace,
    measure: measureOf(node, life, progress, kids.length),
    done: Boolean(node.doneAt) || node.status === "done",
    reserve: node.status === "reserve",
    meter,
    children: depth > 0 ? kids.map((k) => goalCard(life, k, depth - 1, nowMs)) : [],
    childCount: kids.length,
    meta: node.meta,
    endDate: row?.end_date ?? null,
    remainingMin: remainingMinutes(life.tree, life.inputs, life.progress, node.id),
    canPlan: !(Boolean(node.doneAt) || node.status === "done") && node.model !== "fun" && node.model !== "meter",
  };
}

/** The billboard: top-level goals by category, each with its subgoals one level down. */
export function billboard(life: LifeState, nowMs: number): Record<"main" | "career" | "vault", GoalCardView[]> {
  const top = life.tree.children.get(null) ?? [];
  const out: Record<"main" | "career" | "vault", GoalCardView[]> = { main: [], career: [], vault: [] };
  for (const node of top) {
    const card = goalCard(life, node, 1, nowMs);
    // A card shows its first five parts; the rest wait on its page.
    out[node.category].push({ ...card, children: card.children.slice(0, 5) });
  }
  return out;
}
