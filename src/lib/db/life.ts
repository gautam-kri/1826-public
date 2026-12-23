import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { nowIso } from "@/lib/clock";
import { allRows } from "@/lib/db/paged";
import type { Database, Tables } from "@/lib/db/types";
import { visitedContinents } from "@/lib/engine/continents";
import { funCompletion, funDoneCount, funProgress, type FunNode } from "@/lib/engine/fun";
import {
  buildTree,
  computeProgress,
  rootOf,
  type Counters,
  type GoalNode,
  type GoalTotals,
  type ProgressInputs,
  type Tree,
} from "@/lib/engine/goals";
import { SEED_BRIDGES, SEED_CAMPAIGN, SEED_FUN, SEED_GOALS, SEED_LEAVE, SEED_ROUTINES, SKILL_BY_ROOT, UKULELE_SESSIONS } from "@/lib/life/seed";

type Db = SupabaseClient<Database>;

/**
 * The owner's goals with their progress, and the seed that starts them off. Every query names the owner, so the service-role client (the
 * cron, Butler) is as safe here as the page's own.
 */

// ---- Seeding ------------------------------------------------------------------------

function depthOf(key: string, parents: Map<string, string | null>): number {
  let depth = 0;
  let cursor = parents.get(key) ?? null;
  while (cursor) {
    depth += 1;
    cursor = parents.get(cursor) ?? null;
  }
  return depth;
}

/**
 * Sets up a new account once: the goal tree, the routines, the Fun tab's
 * first entries, one trip's leave and a month's campaign. Safe to
 * run twice at the same time: every insert skips what is already there.
 */
export async function ensureSeeded(db: Db, userId: string): Promise<void> {
  const { data: settings } = await db.from("settings").select("life_seeded_at").eq("user_id", userId).maybeSingle();
  if (!settings || settings.life_seeded_at) return;
  // Marked done only if every part went in, so a failure is retried next time.
  let failed = false;

  // Goals, a level at a time so every parent exists before its children.
  const parents = new Map(SEED_GOALS.map((goal) => [goal.key, goal.parent]));
  const { data: existing } = await db.from("life_goals").select("id, key").eq("user_id", userId).not("key", "is", null);
  const ids = new Map<string, string>((existing ?? []).map((row) => [row.key as string, row.id]));
  const levels = new Map<number, typeof SEED_GOALS>();
  for (const goal of SEED_GOALS) {
    const d = depthOf(goal.key, parents);
    levels.set(d, [...(levels.get(d) ?? []), goal]);
  }
  for (const depth of [...levels.keys()].sort((a, b) => a - b)) {
    const rows = (levels.get(depth) ?? [])
      .filter((goal) => !ids.has(goal.key))
      .map((goal) => ({
        user_id: userId,
        key: goal.key,
        parent_id: goal.parent ? (ids.get(goal.parent) ?? null) : null,
        category: goal.category,
        title: goal.title,
        tagline: goal.tagline ?? null,
        description: goal.description ?? null,
        quote: goal.quote ?? null,
        model: goal.model,
        unit: goal.unit ?? null,
        start_value: goal.start ?? null,
        target_value: goal.target ?? null,
        current_value: goal.current ?? null,
        est_hours: goal.estHours ?? null,
        weight: goal.weight ?? 1,
        status: goal.status ?? "active",
        end_date: goal.endDate ?? null,
        meta: (goal.meta ?? {}) as never,
        sort: goal.sort,
      }));
    for (let i = 0; i < rows.length; i += 200) {
      const { data } = await db
        .from("life_goals")
        .upsert(rows.slice(i, i + 200), { onConflict: "user_id,key", ignoreDuplicates: true })
        .select("id, key");
      for (const row of data ?? []) if (row.key) ids.set(row.key, row.id);
    }
    if (rows.some((r) => !ids.has(r.key))) {
      // Another request seeded these at the same moment: read their ids.
      const { data } = await db.from("life_goals").select("id, key").eq("user_id", userId).not("key", "is", null);
      for (const row of data ?? []) if (row.key) ids.set(row.key, row.id);
    }
  }

  const { error: routinesError } = await db.from("routines").upsert(
    SEED_ROUTINES.map((r) => ({
      user_id: userId,
      key: r.key,
      goal_id: r.goal ? (ids.get(r.goal) ?? null) : null,
      title: r.title,
      details: r.details,
      substeps: r.substeps as never,
      weekdays: r.weekdays,
      variants: (r.variants ?? {}) as never,
      slot: r.slot,
      minutes: r.minutes,
      kind: r.kind,
      target: (r.target ?? null) as never,
      xp: r.xp ?? null,
      on_leave: Boolean(r.onLeave),
      sort: r.sort,
    })),
    { onConflict: "user_id,key", ignoreDuplicates: true },
  );
  if (routinesError) failed = true;

  const { error: funError } = await db.from("fun_items").upsert(
    SEED_FUN.map((f) => ({
      user_id: userId,
      key: f.key,
      title: f.title,
      description: "description" in f ? f.description : null,
      done_on: "doneOn" in f ? f.doneOn : null,
      start_day: "startDay" in f ? f.startDay : null,
      end_day: "endDay" in f ? f.endDay : null,
      sort: f.sort,
    })),
    { onConflict: "user_id,key", ignoreDuplicates: true },
  );
  if (funError) failed = true;

  const { data: bridges } = await db.from("fun_items").select("id").eq("user_id", userId).eq("key", "bridges").maybeSingle();
  if (bridges) {
    const { error: bridgeError } = await db.from("fun_items").upsert(
      SEED_BRIDGES.map((title, i) => ({ user_id: userId, key: `bridge.${i}`, parent_id: bridges.id, title, sort: 100 + i })),
      { onConflict: "user_id,key", ignoreDuplicates: true },
    );
    if (bridgeError) failed = true;
  }

  const { data: trip } = await db.from("fun_items").select("id").eq("user_id", userId).eq("key", SEED_LEAVE.fun).maybeSingle();
  const { count: leaves } = await db
    .from("vacations")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("start_day", SEED_LEAVE.start);
  if (!leaves) {
    await db.from("vacations").insert({
      user_id: userId,
      start_day: SEED_LEAVE.start,
      end_day: SEED_LEAVE.end,
      reason: SEED_LEAVE.reason,
      fun_item_id: trip?.id ?? null,
    });
  }

  const campaignGoal = ids.get(SEED_CAMPAIGN.goal);
  if (campaignGoal) {
    const { count } = await db.from("campaigns").select("id", { count: "exact", head: true }).eq("user_id", userId).eq("goal_id", campaignGoal);
    if (!count) {
      await db.from("campaigns").insert({
        user_id: userId,
        goal_id: campaignGoal,
        title: SEED_CAMPAIGN.title,
        start_date: SEED_CAMPAIGN.start,
        end_date: SEED_CAMPAIGN.end,
        mode: SEED_CAMPAIGN.mode,
        minutes: SEED_CAMPAIGN.minutes,
        slot: SEED_CAMPAIGN.slot,
        sessions: UKULELE_SESSIONS as never,
      });
    }
  }

  if (SEED_GOALS.some((goal) => !ids.has(goal.key))) failed = true;
  if (failed) {
    console.error("Seeding 1826 did not finish; it will be tried again.", routinesError ?? funError);
    return;
  }
  await db.from("settings").update({ life_seeded_at: nowIso() }).eq("user_id", userId);
}

// ---- Reading ----------------------------------------------------------------------------

export type GoalRow = Tables<"life_goals">;
export type FunRow = Tables<"fun_items">;

export function toNode(row: GoalRow): GoalNode {
  return {
    id: row.id,
    key: row.key,
    parentId: row.parent_id,
    category: row.category,
    title: row.title,
    model: row.model,
    unit: row.unit,
    startValue: row.start_value === null ? null : Number(row.start_value),
    targetValue: row.target_value === null ? null : Number(row.target_value),
    currentValue: row.current_value === null ? null : Number(row.current_value),
    estHours: row.est_hours === null ? null : Number(row.est_hours),
    weight: Number(row.weight),
    status: row.status,
    doneAt: row.done_at,
    meta: (row.meta && typeof row.meta === "object" && !Array.isArray(row.meta) ? row.meta : {}) as Record<string, unknown>,
    sort: row.sort,
  };
}

export const toFunNode = (row: FunRow): FunNode & FunRow => ({
  ...row,
  parentId: row.parent_id,
  doneOn: row.done_on,
  createdAt: row.created_at,
});

export interface LifeState {
  rows: GoalRow[];
  tree: Tree;
  inputs: ProgressInputs;
  progress: Map<string, number>;
  keyToId: Map<string, string>;
  fun: { rows: Array<FunNode & FunRow>; progress: Map<string, number>; completion: number; done: number };
  /** Classics watched to the end. */
  classicsDone: number;
}

/** The skill a goal trains: its top-level goal's, else the category's. */
export function skillOf(tree: Tree, goalId: string | null): string | null {
  if (!goalId) return null;
  const root = rootOf(tree, goalId);
  if (!root) return null;
  if (typeof root.meta.skill === "string") return root.meta.skill;
  if (root.key && SKILL_BY_ROOT[root.key]) return SKILL_BY_ROOT[root.key];
  return root.category === "career" ? "desk" : root.category === "vault" ? "vault" : "mind";
}

/** Totals per goal and the Desk plan's counters, from what the ticks recorded. */
export function aggregateEvents(
  events: Array<{ goal_id: string | null; counter: string | null; minutes: number; units: number; value: number | null; created_at: string | null }>,
): { totals: Map<string, GoalTotals>; counters: Counters } {
  const totals = new Map<string, GoalTotals>();
  const latest = new Map<string, string>();
  const counters: Counters = {};
  for (const e of events) {
    if (e.counter) {
      const prev = counters[e.counter] ?? { sum: 0, max: 0 };
      const amount = Number(e.units);
      counters[e.counter] = { sum: prev.sum + amount, max: Math.max(prev.max, amount) };
      continue;
    }
    if (!e.goal_id) continue;
    const prev = totals.get(e.goal_id) ?? { minutes: 0, units: 0, value: null };
    let value = prev.value;
    if (e.value !== null && e.value !== undefined) {
      const at = e.created_at ?? "";
      if (!latest.has(e.goal_id) || at >= (latest.get(e.goal_id) ?? "")) {
        latest.set(e.goal_id, at);
        value = Number(e.value);
      }
    }
    totals.set(e.goal_id, { minutes: prev.minutes + Number(e.minutes), units: prev.units + Number(e.units), value });
  }
  return { totals, counters };
}

export async function loadLife(db: Db, userId: string): Promise<LifeState> {
  const [goalsRes, eventsRes, funRes] = await Promise.all([
    allRows((lo, hi) => db.from("life_goals").select("*").eq("user_id", userId).order("sort").order("id").range(lo, hi)),
    allRows((lo, hi) =>
      db
        .from("progress_events")
        .select("goal_id, counter, minutes, units, value, created_at")
        .eq("user_id", userId)
        .order("created_at")
        .order("id")
        .range(lo, hi),
    ),
    allRows((lo, hi) => db.from("fun_items").select("*").eq("user_id", userId).order("sort").order("id").range(lo, hi)),
  ]);

  const rows = goalsRes.rows;
  const tree = buildTree(rows.map(toNode));
  const { totals, counters } = aggregateEvents(eventsRes.rows);

  const funRows = funRes.rows.map(toFunNode);
  const funP = funProgress(funRows);
  const completion = funCompletion(funRows, funP);

  const inputs: ProgressInputs = { totals, counters, fun: completion, continents: visitedContinents(funRows) };
  const progress = computeProgress(tree, inputs);
  const keyToId = new Map(rows.filter((r) => r.key).map((r) => [r.key as string, r.id]));

  const classicsId = keyToId.get("vault.classics");
  const classicsDone = classicsId ? (tree.children.get(classicsId) ?? []).filter((n) => (progress.get(n.id) ?? 0) >= 1).length : 0;

  return {
    rows,
    tree,
    inputs,
    progress,
    keyToId,
    fun: { rows: funRows, progress: funP, completion, done: funDoneCount(funRows) },
    classicsDone,
  };
}
