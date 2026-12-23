import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { LOCALE } from "@/config/owner";
import { nowIso } from "@/lib/clock";
import type { ButlerDay } from "@/lib/ai/prompts/life";
import type { LifeState } from "@/lib/db/life";
import { markSick, unmarkSick } from "@/lib/db/sick";
import { addOwnTask, bumpPlan, tickTask, type TaskRow } from "@/lib/db/today";
import type { Database, Json } from "@/lib/db/types";
import { addDays, inWindow, type DayString } from "@/lib/engine/dates";
import type { Effect } from "@/lib/engine/goals";

type Db = SupabaseClient<Database>;

/**
 * Butler's changes to the checklist, applied, each with a way back:
 * ticks, numbers, work moved to later days, things added, a task or routine
 * rewritten. Only today's tasks and his own routines can be touched, and only
 * what he asked for (the prompt says so; this checks the ids).
 */

export type UndoOp =
  | { type: "tick"; taskId: string; done: boolean; value: number | null }
  | { type: "delete"; ids: string[] }
  /** Take a copy pinned to a day back off it. */
  | { type: "unpin"; ids: string[] }
  /** Bring back what was dropped. */
  | { type: "undrop"; keys: Array<{ source: string; ref: string }> }
  | { type: "task"; id: string; title: string; details: string | null; substeps: Json }
  | { type: "override"; day: DayString; key: string; previous: Json | null }
  | { type: "routine"; id: string; title: string; details: string | null; substeps: Json; variants: Json }
  /** Sick days taken off again, and the work cap as it was. */
  | { type: "sick"; id: string; previousCap?: Json | null };

export interface Applied {
  changes: string[];
  undo: UndoOp[];
}

const asObject = (v: Json | null | undefined): Record<string, Json | undefined> =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, Json | undefined>) : {};

export async function applyButlerDay(
  db: Db,
  userId: string,
  today: DayString,
  tasks: TaskRow[],
  life: LifeState,
  out: ButlerDay,
): Promise<Applied> {
  const changes: string[] = [];
  const undo: UndoOp[] = [];
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const goalOk = (id: string | null) => (id && life.tree.byId.has(id) ? id : null);

  for (const id of out.tick) {
    const t = byId.get(id);
    if (!t || t.done_at || t.kind !== "task") continue;
    const r = await tickTask(db, userId, id, { done: true });
    if (r.error) continue;
    undo.push({ type: "tick", taskId: id, done: false, value: t.value === null ? null : Number(t.value) });
    changes.push(`Ticked: ${t.title}`);
  }
  for (const id of out.untick) {
    const t = byId.get(id);
    if (!t || !t.done_at) continue;
    const r = await tickTask(db, userId, id, { done: false });
    if (r.error) continue;
    undo.push({ type: "tick", taskId: id, done: true, value: t.value === null ? null : Number(t.value) });
    changes.push(`Unticked: ${t.title}`);
  }
  for (const v of out.values) {
    const t = byId.get(v.task_id);
    if (!t || t.kind === "task") continue;
    const r = await tickTask(db, userId, t.id, { done: true, value: v.value });
    if (r.error) continue;
    undo.push({ type: "tick", taskId: t.id, done: Boolean(t.done_at), value: t.value === null ? null : Number(t.value) });
    changes.push(`${t.title}: ${v.value.toLocaleString(LOCALE)}${r.missed ? " (over the line)" : ""}`);
  }

  const added: string[] = [];
  // A named date: the same piece of work, pinned there, so nothing else moves it.
  const pinned: string[] = [];
  for (const m of out.move) {
    const t = byId.get(m.task_id);
    if (!t || t.done_at || m.to <= today || !inWindow(m.to) || m.to > addDays(today, 90)) continue;
    const { data: copy } = await db
      .from("day_tasks")
      .upsert(
        {
          user_id: userId,
          day: m.to,
          source: t.source,
          ref: t.ref,
          goal_id: t.goal_id,
          skill: t.skill,
          title: t.title,
          details: t.details,
          substeps: t.substeps,
          start_min: null,
          minutes: t.minutes,
          xp: t.xp,
          kind: t.kind,
          target: t.target,
          effects: t.effects,
          carried_from: t.carried_from ?? today,
          pinned: true,
        },
        { onConflict: "user_id,day,source,ref" },
      )
      .select("id")
      .single();
    if (copy?.id) {
      pinned.push(copy.id);
      changes.push(`Moved to ${m.to.slice(8, 10)}/${m.to.slice(5, 7)}: ${t.title}`);
    }
  }
  if (pinned.length > 0) undo.push({ type: "unpin", ids: pinned });

  // Forget it: it stops coming back.
  const dropped: Array<{ source: string; ref: string }> = [];
  for (const id of out.drop) {
    const t = byId.get(id);
    if (!t || t.done_at) continue;
    await db.from("day_tasks").update({ dismissed_at: nowIso() }).eq("user_id", userId).eq("source", t.source).eq("ref", t.ref).is("done_at", null);
    dropped.push({ source: t.source, ref: t.ref });
    changes.push(`Dropped: ${t.title}`);
  }
  if (dropped.length > 0) undo.push({ type: "undrop", keys: dropped });

  for (const a of out.add) {
    if (!inWindow(a.day) || a.day < today || a.day > addDays(today, 60)) continue;
    const goalId = goalOk(a.goal_id);
    const effects: Effect[] = goalId ? [{ goalId, minutes: a.minutes, ...(a.units !== null ? { units: a.units } : {}) }] : [];
    const r = await addOwnTask(
      db,
      userId,
      a.day,
      { title: a.title, details: a.details || null, substeps: a.substeps, goalId, minutes: a.minutes, effects, done: a.done && a.day === today, source: "butler" },
      life,
    );
    if (r.id) {
      added.push(r.id);
      changes.push(a.done ? `Logged: ${a.title}` : `Added for ${a.day === today ? "today" : `${a.day.slice(8, 10)}/${a.day.slice(5, 7)}`}: ${a.title}`);
    }
  }
  if (added.length > 0) undo.push({ type: "delete", ids: added });

  if (out.rewrite_today.length > 0) {
    const { data: notes } = await db.from("day_notes").select("overrides").eq("user_id", userId).eq("day", today).maybeSingle();
    const overrides = { ...asObject(notes?.overrides ?? null) };
    for (const w of out.rewrite_today) {
      const t = byId.get(w.task_id);
      if (!t) continue;
      const patch: { title?: string; details?: string; substeps?: Json } = {};
      if (w.title) patch.title = w.title.slice(0, 200);
      if (w.details) patch.details = w.details;
      if (w.substeps) patch.substeps = w.substeps;
      if (Object.keys(patch).length === 0) continue;
      await db.from("day_tasks").update(patch).eq("user_id", userId).eq("id", t.id);
      undo.push({ type: "task", id: t.id, title: t.title, details: t.details, substeps: t.substeps });
      const key = `${t.source}:${t.ref}`;
      undo.push({ type: "override", day: today, key, previous: overrides[key] ?? null });
      overrides[key] = { ...asObject(overrides[key] ?? null), ...(patch as Record<string, Json>) } as Json;
      changes.push(`Rewrote today's ${w.title ?? t.title}`);
    }
    await db.from("day_notes").upsert({ user_id: userId, day: today, overrides: overrides as Json }, { onConflict: "user_id,day" });
  }

  for (const m of out.sick) {
    const marked = await markSick(db, userId, m);
    if ("error" in marked) continue;
    undo.push({ type: "sick", id: marked.id, ...(marked.previousCap !== undefined ? { previousCap: marked.previousCap } : {}) });
    changes.push(marked.summary);
  }

  if (out.rewrite_routine.length > 0) {
    const ids = [...new Set(out.rewrite_routine.map((r) => r.routine_id))];
    const { data: routines } = await db.from("routines").select("*").eq("user_id", userId).in("id", ids);
    for (const r of routines ?? []) {
      undo.push({ type: "routine", id: r.id, title: r.title, details: r.details, substeps: r.substeps, variants: r.variants });
      let title = r.title;
      let details = r.details;
      let substeps: Json = r.substeps;
      const variants = { ...asObject(r.variants) };
      for (const w of out.rewrite_routine.filter((x) => x.routine_id === r.id)) {
        if (w.weekday === 0) {
          if (w.title) title = w.title;
          if (w.details) details = w.details;
          if (w.substeps) substeps = w.substeps;
          // A change for every day also replaces each day's own version.
          for (const k of Object.keys(variants)) {
            const v = { ...asObject(variants[k] ?? null) };
            if (w.details) v.details = w.details;
            if (w.substeps) v.substeps = w.substeps;
            variants[k] = v as Json;
          }
        } else {
          const v = { ...asObject(variants[String(w.weekday)] ?? null) };
          if (w.title) v.title = w.title;
          if (w.details) v.details = w.details;
          if (w.substeps) v.substeps = w.substeps;
          variants[String(w.weekday)] = v as Json;
        }
      }
      await db.from("routines").update({ title, details, substeps, variants: variants as Json }).eq("user_id", userId).eq("id", r.id);
      changes.push(`Changed the routine for upcoming days: ${r.title}`);
    }
    await bumpPlan(db, userId);
  }

  return { changes, undo };
}

/** Takes Butler's changes back, last first. */
export async function undoButlerDay(db: Db, userId: string, ops: UndoOp[]): Promise<void> {
  for (const op of [...ops].reverse()) {
    if (op.type === "tick") {
      await tickTask(db, userId, op.taskId, { done: op.done, value: op.value });
    } else if (op.type === "delete") {
      await db.from("day_tasks").delete().eq("user_id", userId).in("id", op.ids).in("source", ["butler", "manual"]);
    } else if (op.type === "unpin") {
      await db.from("day_tasks").delete().eq("user_id", userId).in("id", op.ids).eq("pinned", true).is("done_at", null);
    } else if (op.type === "undrop") {
      for (const k of op.keys) {
        await db.from("day_tasks").update({ dismissed_at: null }).eq("user_id", userId).eq("source", k.source as TaskRow["source"]).eq("ref", k.ref);
      }
    } else if (op.type === "task") {
      await db.from("day_tasks").update({ title: op.title, details: op.details, substeps: op.substeps }).eq("user_id", userId).eq("id", op.id);
    } else if (op.type === "override") {
      const { data: notes } = await db.from("day_notes").select("overrides").eq("user_id", userId).eq("day", op.day).maybeSingle();
      const overrides = { ...asObject(notes?.overrides ?? null) };
      if (op.previous === null) delete overrides[op.key];
      else overrides[op.key] = op.previous;
      await db.from("day_notes").update({ overrides: overrides as Json }).eq("user_id", userId).eq("day", op.day);
    } else if (op.type === "sick") {
      await unmarkSick(db, userId, op.id, op.previousCap);
    } else if (op.type === "routine") {
      await db
        .from("routines")
        .update({ title: op.title, details: op.details, substeps: op.substeps, variants: op.variants })
        .eq("user_id", userId)
        .eq("id", op.id);
      await bumpPlan(db, userId);
    }
  }
}
