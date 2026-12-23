import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { callJson } from "@/lib/ai/gemini";
import { butlerDaySchema, butlerDaySystem } from "@/lib/ai/prompts/life";
import { applyButlerDay, type UndoOp } from "@/lib/db/butlerDay";
import { goalCatalogue } from "@/lib/db/catalogue";
import { loadLife } from "@/lib/db/life";
import { carryState, loadPlanContext, materializeDay, planAhead, readStrings, readTarget } from "@/lib/db/today";
import { goalPath } from "@/lib/db/todayView";
import { now as clockNow } from "@/lib/clock";
import type { Database } from "@/lib/db/types";
import { addDays, formatClock, formatLocal, localDay, minutesOfDay } from "@/lib/engine/dates";

type Db = SupabaseClient<Database>;

export interface DayChange {
  reply: string;
  changes: string[];
  undo: UndoOp[];
}

/**
 * Telling Butler about the day: what was done, what was not and why,
 * what to move, what to redesign. He replies in character and changes the
 * checklist to match; every change comes back with a way to undo it. Used by
 * the Butler sheet on Today and by the conversation everywhere else.
 * Throws AiError when the model cannot be reached.
 */
export async function changeDay(db: Db, userId: string, text: string, taskId: string | null = null, opts: { record?: boolean } = {}): Promise<DayChange> {
  const now = clockNow();
  const today = localDay(now);
  await materializeDay(db, userId, today);
  const life = await loadLife(db, userId);
  const [{ data: tasks }, ctx] = await Promise.all([
    db.from("day_tasks").select("*").eq("user_id", userId).eq("day", today).order("sort"),
    loadPlanContext(db, userId, life),
  ]);
  const list = tasks ?? [];

  const [{ plan: tomorrow }] = planAhead(ctx, addDays(today, 1), addDays(today, 1), await carryState(db, userId, addDays(today, 1), ctx));
  const about = taskId ? list.find((t) => t.id === taskId) : null;
  const aboutRoutine = about?.source === "routine" ? ctx.routines.find((r) => r.id === about.ref) : null;

  const context = [
    `Now: ${formatLocal(now, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}, his time (${formatClock(minutesOfDay(now))}). Today is ${today}.`,
    `TODAY'S LIST (task_id | time | done? | title | goal | source | minutes | number):`,
    ...list.map((t) => {
      const target = readTarget(t.target);
      return `${t.id} | ${t.start_min === null ? "all day" : formatClock(t.start_min)} | ${t.done_at ? "done" : "not done"} | ${t.title} | ${t.goal_id ? goalPath(life, t.goal_id) : "-"} | ${t.source} | ${t.minutes} | ${target ? `${target.label}${target.max ? ` (max ${target.max})` : ""}${target.min ? ` (min ${target.min})` : ""}: ${t.value ?? "not entered"}` : "-"}`;
    }),
    `TOMORROW (as planned now): ${tomorrow.tasks.map((t) => `${t.startMin === null ? "all day" : formatClock(t.startMin)} ${t.title}`).join("; ") || "nothing"}`,
    `ROUTINES (routine_id | title | weekdays):`,
    ...ctx.routines.map((r) => `${r.id} | ${r.title} | ${r.weekdays.join(",")}`),
    about
      ? `HE IS ASKING ABOUT: ${about.id} | ${about.title}\nIts steps: ${readStrings(about.substeps).join("; ")}\nIts details: ${about.details ?? ""}${aboutRoutine ? `\nIt comes from routine ${aboutRoutine.id} (${aboutRoutine.title}); weekday versions: ${JSON.stringify(aboutRoutine.variants).slice(0, 3000)}` : ""}`
      : "",
    `GOALS (id | path | measure):\n${goalCatalogue(life)}`,
  ]
    .filter(Boolean)
    .join("\n");

  const out = await callJson(butlerDaySchema, butlerDaySystem(context), text);
  const applied = await applyButlerDay(db, userId, today, list, life, out);

  if (opts.record !== false) {
    // Kept with the rest of the conversation, so Butler remembers it elsewhere.
    await db.from("butler_messages").insert([
      { user_id: userId, role: "user", content: text, channel: "app" },
      { user_id: userId, role: "assistant", content: out.reply, channel: "app", event: "day" },
    ]);
  }

  return { reply: out.reply, changes: applied.changes, undo: applied.undo };
}
