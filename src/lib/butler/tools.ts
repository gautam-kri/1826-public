import "server-only";

import { randomUUID } from "node:crypto";

import { z } from "zod";

import { changeDay } from "@/lib/butler/dayChange";
import { clearedAt } from "@/lib/butler/history";
import { remember, searchMemories } from "@/lib/butler/memory";
import type { createAdminClient } from "@/lib/db/admin";
import { undoButlerDay, type UndoOp } from "@/lib/db/butlerDay";
import { goalCard } from "@/lib/db/goalsView";
import { judgeText } from "@/lib/db/judge";
import { markSick, unmarkSick } from "@/lib/db/sick";
import { loadLife } from "@/lib/db/life";
import { addOwnTask, bumpPlan, materializeDay, readTarget, tickTask } from "@/lib/db/today";
import { goalPath } from "@/lib/db/todayView";
import type { Json } from "@/lib/db/types";
import { attendanceSummary } from "@/lib/engine/classes";
import { nowIso } from "@/lib/clock";
import { formatClock, formatLocal, inWindow, localDay, minutesOfDay, parseLocal } from "@/lib/engine/dates";
import { cancelPushes, schedulePush } from "@/lib/schedule";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * What Butler can do. Every tool runs for one owner with the
 * service-role client, so every query names him. Butler may only use them for
 * what he has asked for in the conversation; each write is re-validated here
 * and reported back in the reply as an action he can undo.
 */

export interface ToolContext {
  admin: Admin;
  userId: string;
  now: Date;
}

/** How to take a write back: delete what was inserted, or put the old values back. */
export type Undo =
  | { type: "delete"; table: UndoTable; ids: string[] }
  | { type: "restore"; table: UndoTable; id: string; values: Record<string, Json> }
  | { type: "cancel_push"; id: string }
  /** A checklist change: ticks, added tasks, Butler's rearrangements. */
  | { type: "day_ops"; ops: UndoOp[] }
  /** Sick days taken off again, and the work cap as it was before they were written in. */
  | { type: "sick"; id: string; previousCap?: Json | null };

export type UndoTable =
  | "butler_memories"
  | "classes"
  | "attendance"
  | "settings";

export interface ButlerAction {
  id: string;
  tool: string;
  summary: string;
  undo: Undo | null;
}

export interface ToolResult {
  /** What the model is told. */
  result: string;
  action?: ButlerAction;
  isError?: boolean;
}

interface ToolDef<S extends z.ZodType> {
  name: string;
  description: string;
  input: S;
  run: (ctx: ToolContext, input: z.output<S>) => Promise<ToolResult>;
}

function tool<S extends z.ZodType>(def: ToolDef<S>): ToolDef<z.ZodType> {
  return def as unknown as ToolDef<z.ZodType>;
}

function action(tool: string, summary: string, undo: Undo | null): ButlerAction {
  return { id: randomUUID(), tool, summary, undo };
}

const dayString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const localTime = z.string().describe('His local date and time, "YYYY-MM-DDTHH:MM"');

// ---------------------------------------------------------------------------

const TOOLS: Array<ToolDef<z.ZodType>> = [
  tool({
    name: "remember",
    description:
      "Save something to long-term memory: an instruction for how you should behave from now on, or a lasting fact, preference, person or dated event in his life. Use when he tells you to remember something, or states a lasting instruction.",
    input: z.object({
      kind: z.enum(["instruction", "fact", "preference", "person", "event"]),
      content: z.string().min(3).max(500).describe("One short third-person sentence, dates written out."),
    }),
    async run({ admin, userId }, input) {
      const saved = await remember(admin, userId, { kind: input.kind, content: input.content });
      if (!saved) return { result: "Could not save that.", isError: true };
      if (saved.existed) return { result: "Already remembered." };
      return {
        result: "Remembered.",
        action: action("remember", `Remembered: ${input.content}`, { type: "delete", table: "butler_memories", ids: [saved.id] }),
      };
    },
  }),

  tool({
    name: "forget",
    description: "Delete memories about something, when he asks you to forget it or says a remembered thing is wrong.",
    input: z.object({ about: z.string().min(2).max(200) }),
    async run({ admin, userId }, input) {
      const found = await searchMemories(admin, userId, input.about, 3);
      if (found.length === 0) return { result: "Nothing matching was remembered." };
      await admin
        .from("butler_memories")
        .delete()
        .eq("user_id", userId)
        .in(
          "id",
          found.map((m) => m.id),
        );
      return {
        result: `Forgot: ${found.map((m) => m.content).join(" | ")}`,
        action: action("forget", `Forgot ${found.length} ${found.length === 1 ? "memory" : "memories"}`, null),
      };
    },
  }),

  tool({
    name: "set_reminder",
    description:
      "Remind him of something at a time: you will send a notification. Give either `at` or `in_minutes`.",
    input: z.object({
      text: z.string().min(2).max(300).describe("What you will say then, in your own voice, addressed to him."),
      at: localTime.optional(),
      in_minutes: z.number().int().min(1).max(60 * 24 * 60).optional(),
    }),
    async run({ admin, userId, now }, input) {
      const when = input.in_minutes ? new Date(now.getTime() + input.in_minutes * 60_000) : input.at ? parseLocal(input.at) : null;
      if (!when) return { result: "Give a time: `at` as YYYY-MM-DDTHH:MM, or `in_minutes`.", isError: true };
      if (when.getTime() < now.getTime() + 30_000) return { result: "That time has already passed.", isError: true };
      const id = await schedulePush(admin, {
        userId,
        fireAt: when,
        kind: "reminder",
        title: "Butler",
        body: input.text,
        url: "/butler",
        speak: true,
      });
      if (!id) return { result: "Could not set the reminder.", isError: true };
      return {
        result: `Reminder set for ${formatLocal(when)}.`,
        action: action("set_reminder", `Reminder for ${formatLocal(when)}: ${input.text}`, { type: "cancel_push", id }),
      };
    },
  }),

  tool({
    name: "cancel_reminder",
    description: "Cancel pending reminders whose words match.",
    input: z.object({ about: z.string().min(2).max(200) }),
    async run({ admin, userId }, input) {
      const { data } = await admin
        .from("scheduled_pushes")
        .select("id, body, fire_at")
        .eq("user_id", userId)
        .eq("kind", "reminder")
        .is("sent_at", null)
        .is("cancelled_at", null)
        .ilike("body", `%${input.about.replace(/[%_]/g, "")}%`);
      const rows = data ?? [];
      if (rows.length === 0) return { result: "No pending reminder matches." };
      await admin
        .from("scheduled_pushes")
        .update({ cancelled_at: nowIso() })
        .in(
          "id",
          rows.map((r) => r.id),
        );
      return { result: `Cancelled ${rows.length}.`, action: action("cancel_reminder", `Cancelled ${rows.length} reminder(s)`, null) };
    },
  }),

  tool({
    name: "day_list",
    description:
      "A day's checklist: every task with its [task id], time, minutes, whether it is ticked and the goal it serves, and how much of the day is done. Today unless a day is given.",
    input: z.object({ day: dayString.optional() }),
    async run({ admin, userId, now }, input) {
      const day = input.day ?? localDay(now);
      if (!inWindow(day)) return { result: "Outside 1826's window.", isError: true };
      if (day >= localDay(now)) await materializeDay(admin, userId, day);
      const [{ data: tasks }, life] = await Promise.all([
        admin.from("day_tasks").select("*").eq("user_id", userId).eq("day", day).order("sort").order("start_min"),
        loadLife(admin, userId),
      ]);
      const list = tasks ?? [];
      if (list.length === 0) return { result: `${day}: nothing on the list.` };
      const total = list.reduce((sum, t) => sum + Math.max(1, t.minutes), 0);
      const done = list.filter((t) => t.done_at).reduce((sum, t) => sum + Math.max(1, t.minutes), 0);
      return {
        result: [
          `${day}: ${list.filter((t) => t.done_at).length} of ${list.length} ticked, ${Math.round((100 * done) / total)}% of its time.`,
          ...list.map((t) => {
            const target = readTarget(t.target);
            return `[task ${t.id}] ${t.start_min === null ? "any time" : formatClock(t.start_min)} ${t.title} (${t.minutes} min) ${t.done_at ? "DONE" : "not done"}${target ? `, ${target.label}: ${t.value ?? "not entered"}` : ""}${t.goal_id && life.tree.byId.has(t.goal_id) ? `, for ${goalPath(life, t.goal_id)}` : ""}`;
          }),
        ].join("\n"),
      };
    },
  }),

  tool({
    name: "tick_task",
    description:
      "Tick a task on his checklist (or untick it, done false) when he says he did it. For a number task (calories, a score) pass the value. Only for tasks he says are done.",
    input: z.object({ taskId: z.uuid(), done: z.boolean().default(true), value: z.number().nullable().optional() }),
    async run({ admin, userId }, input) {
      const { data: before } = await admin.from("day_tasks").select("title, done_at, value").eq("user_id", userId).eq("id", input.taskId).maybeSingle();
      if (!before) return { result: "That task is not on the list.", isError: true };
      const result = await tickTask(admin, userId, input.taskId, { done: input.done, value: input.value });
      if (result.error) return { result: result.error, isError: true };
      const undo: UndoOp[] = [{ type: "tick", taskId: input.taskId, done: Boolean(before.done_at), value: before.value === null ? null : Number(before.value) }];
      return {
        result: result.done ? `Ticked: ${before.title}${result.crit ? " (a crit, double XP)" : ""}, +${result.xp} XP.` : result.missed ? `Saved, but ${before.title} missed its number, so it stays unticked.` : `Unticked: ${before.title}.`,
        action: action("tick_task", result.done ? `Ticked ${before.title}` : `Unticked ${before.title}`, { type: "day_ops", ops: undo }),
      };
    },
  }),

  tool({
    name: "add_task",
    description:
      "Put one thing on his checklist for a day (today unless given), in his words: a title, minutes, an optional time (HH:MM), the goal it serves if obvious, and steps that need no thought. done true logs something he already did today.",
    input: z.object({
      title: z.string().min(1).max(200),
      day: dayString.optional(),
      minutes: z.number().int().min(0).max(600).default(30),
      at: z.string().regex(/^\d{1,2}:\d{2}$/).optional(),
      goalId: z.uuid().nullable().optional(),
      details: z.string().max(1500).optional(),
      substeps: z.array(z.string().min(1).max(300)).max(8).optional(),
      done: z.boolean().default(false),
    }),
    async run({ admin, userId, now }, input) {
      const day = input.day ?? localDay(now);
      if (!inWindow(day) || day < localDay(now)) return { result: "Only today or a later day.", isError: true };
      const startMin = input.at ? Number(input.at.split(":")[0]) * 60 + Number(input.at.split(":")[1]) : null;
      const added = await addOwnTask(admin, userId, day, {
        title: input.title,
        minutes: input.minutes,
        startMin: startMin !== null && startMin < 1440 ? startMin : null,
        goalId: input.goalId ?? null,
        details: input.details ?? null,
        substeps: input.substeps ?? [],
        done: input.done && day === localDay(now),
        source: "butler",
      });
      if (added.error || !added.id) return { result: added.error ?? "Could not add it.", isError: true };
      if (startMin === null) await bumpPlan(admin, userId);
      return {
        result: `On the list for ${day}: ${input.title}${input.done ? " (ticked)" : ""}.`,
        action: action("add_task", `Added ${input.title}${day === localDay(now) ? "" : ` for ${day}`}`, { type: "day_ops", ops: [{ type: "delete", ids: [added.id] }] }),
      };
    },
  }),

  tool({
    name: "log_progress",
    description:
      "Log something he did toward his goals that was not on the list (\"watched a chapter of Fantômas\", \"tied a new knot\", \"40 on the drill\"): judged against his goals, it is added to today's list already ticked, so its bar moves.",
    input: z.object({ text: z.string().min(3).max(600) }),
    async run({ admin, userId, now }, input) {
      const life = await loadLife(admin, userId);
      let judged;
      try {
        judged = await judgeText(life, { text: input.text, mode: "log" });
      } catch {
        return { result: "Could not judge that just now.", isError: true };
      }
      const added = await addOwnTask(
        admin,
        userId,
        localDay(now),
        { title: judged.title, minutes: judged.minutes, goalId: judged.goalId, effects: judged.effects, details: judged.details, substeps: judged.substeps, done: true, source: "butler" },
        life,
      );
      if (added.error || !added.id) return { result: added.error ?? "Could not log it.", isError: true };
      return {
        result: `Logged: ${judged.title}${judged.goalPath ? `, toward ${judged.goalPath} (+${judged.goalPct.toFixed(2)}% there, +${judged.rootPct.toFixed(2)}% on the big goal)` : ", toward no goal"}, +${added.xp ?? 0} XP.`,
        action: action("log_progress", `Logged ${judged.title}`, { type: "day_ops", ops: [{ type: "delete", ids: [added.id] }] }),
      };
    },
  }),

  tool({
    name: "change_plan",
    description:
      "Change his checklist the way he asks: move or drop tasks, push work to later days, redesign today's workout (\"this machine is not in my gym\"), make the days after a calorie blow-out lighter, swap things around. Pass his request in his words, with any reason he gave. It changes the list and says what changed.",
    input: z.object({ request: z.string().min(3).max(2000), taskId: z.uuid().nullable().optional() }),
    async run({ admin, userId }, input) {
      let change;
      try {
        change = await changeDay(admin, userId, input.request, input.taskId ?? null, { record: false });
      } catch {
        return { result: "Could not change the plan just now.", isError: true };
      }
      return {
        result: `${change.changes.length > 0 ? `Changed: ${change.changes.join("; ")}.` : "Nothing needed changing."} What the planner said: ${change.reply}`,
        action: change.undo.length > 0 ? action("change_plan", change.changes.join("; ").slice(0, 300) || "Changed the plan", { type: "day_ops", ops: change.undo }) : undefined,
      };
    },
  }),

  tool({
    name: "goal_details",
    description: "One goal in full: its bar, pace, measure, and every part with its own bar and [goal id]. For questions about a goal or which part to work on.",
    input: z.object({ goalId: z.uuid() }),
    async run({ admin, userId, now }, input) {
      const life = await loadLife(admin, userId);
      const node = life.tree.byId.get(input.goalId);
      if (!node) return { result: "No such goal.", isError: true };
      const card = goalCard(life, node, 1, now.getTime());
      const pctOf = (x: number) => `${(x * 100).toFixed(1)}%`;
      return {
        result: [
          `${goalPath(life, node.id)}: ${pctOf(card.progress)}${card.pace !== null ? ` (pace ${pctOf(card.pace)})` : ""}${card.measure ? `, ${card.measure}` : ""}.${card.description ? ` ${card.description}` : ""}`,
          ...card.children.slice(0, 40).map((c) => `- [goal ${c.id}] ${c.title}: ${pctOf(c.progress)}${c.measure ? `, ${c.measure}` : ""}${c.reserve ? " (in reserve)" : ""}`),
          card.childCount > 40 ? `and ${card.childCount - 40} more parts.` : "",
        ]
          .filter(Boolean)
          .join("\n"),
      };
    },
  }),

  tool({
    name: "set_timetable",
    description:
      "Save his class timetable (his course codes), so you can remind him before each class and track attendance. With replace, it replaces the whole timetable.",
    input: z.object({
      replace: z.boolean(),
      classes: z
        .array(
          z.object({
            course: z.string().min(1).max(40).describe("Course code, e.g. 'CT 201'"),
            title: z.string().max(120).nullable().default(null),
            room: z.string().max(60).nullable().default(null),
            weekday: z.number().int().min(1).max(7).describe("1 Monday to 7 Sunday"),
            start: z.string().regex(/^\d{1,2}:\d{2}$/),
            end: z.string().regex(/^\d{1,2}:\d{2}$/),
          }),
        )
        .min(1)
        .max(60),
    }),
    async run({ admin, userId }, input) {
      const toMin = (hhmm: string) => {
        const [h, m] = hhmm.split(":").map(Number);
        return h * 60 + m;
      };
      const rows = input.classes
        .map((c) => ({ ...c, start_min: toMin(c.start), end_min: toMin(c.end) }))
        .filter((c) => c.end_min > c.start_min && c.start_min < 1440);
      if (rows.length === 0) return { result: "None of those classes had a valid time.", isError: true };
      if (input.replace) await admin.from("classes").delete().eq("user_id", userId);
      const { data, error } = await admin
        .from("classes")
        .insert(
          rows.map((c) => ({
            user_id: userId,
            course: c.course,
            title: c.title,
            room: c.room,
            weekday: c.weekday,
            start_min: c.start_min,
            end_min: Math.min(1440, c.end_min),
          })),
        )
        .select("id");
      if (error || !data) return { result: "Could not save the timetable.", isError: true };
      return {
        result: `Saved ${data.length} classes.`,
        action: action("set_timetable", `Saved ${data.length} classes to the timetable`, {
          type: "delete",
          table: "classes",
          ids: data.map((r) => r.id),
        }),
      };
    },
  }),

  tool({
    name: "record_attendance",
    description: "Record whether he went to a class.",
    input: z.object({
      course: z.string().min(1).max(40),
      day: dayString.optional(),
      start: z.string().regex(/^\d{1,2}:\d{2}$/).optional(),
      attended: z.boolean(),
    }),
    async run({ admin, userId, now }, input) {
      const day = input.day ?? localDay(now);
      const [h, m] = (input.start ?? "0:00").split(":").map(Number);
      const { data, error } = await admin
        .from("attendance")
        .upsert(
          { user_id: userId, course: input.course, day, start_min: h * 60 + m, attended: input.attended },
          { onConflict: "user_id,course,day,start_min" },
        )
        .select("id")
        .single();
      if (error || !data) return { result: "Could not record it.", isError: true };

      const [{ data: settings }, { data: rows }] = await Promise.all([
        admin.from("settings").select("attendance_min_pct").eq("user_id", userId).maybeSingle(),
        admin.from("attendance").select("attended").eq("user_id", userId).eq("course", input.course),
      ]);
      const summary = attendanceSummary(
        input.course,
        (rows ?? []).filter((r) => r.attended).length,
        (rows ?? []).length,
        settings?.attendance_min_pct ?? 75,
      );
      return {
        result: `Recorded. ${input.course}: ${summary.attended}/${summary.held}${summary.percent !== null ? ` (${summary.percent.toFixed(0)}%)` : ""}; ${summary.mustAttend > 0 ? `must attend the next ${summary.mustAttend}` : `can miss ${summary.canMiss} more`}.`,
        action: action("record_attendance", `${input.course} on ${day}: ${input.attended ? "went" : "skipped"}`, {
          type: "delete",
          table: "attendance",
          ids: [data.id],
        }),
      };
    },
  }),

  tool({
    name: "search_history",
    description: "Search what he has done and said — ticked tasks, the Fun tab and past conversations — for words.",
    input: z.object({ query: z.string().min(2).max(100) }),
    async run({ admin, userId }, input) {
      const q = `%${input.query.replace(/[%_]/g, "")}%`;
      const [tasks, fun, talk] = await Promise.all([
        admin.from("day_tasks").select("day, title, done_at").eq("user_id", userId).ilike("title", q).order("day", { ascending: false }).limit(8),
        admin.from("fun_items").select("title, done_on, note").eq("user_id", userId).ilike("title", q).limit(6),
        admin.from("butler_messages").select("created_at, role, content").eq("user_id", userId).gt("created_at", await clearedAt(admin, userId)).ilike("content", q).order("created_at", { ascending: false }).limit(6),
      ]);
      const out = [
        ...(tasks.data ?? []).map((r) => `task ${r.day}: ${r.title} (${r.done_at ? "done" : "not done"})`),
        ...(fun.data ?? []).map((r) => `fun: ${r.title}${r.done_on ? `, done ${r.done_on}` : ", not yet"}${r.note ? ` (${r.note})` : ""}`),
        ...(talk.data ?? []).map((r) => `${r.role === "user" ? "he said" : "you said"} ${r.created_at?.slice(0, 10)}: ${r.content.slice(0, 160)}`),
      ];
      return { result: out.length === 0 ? "Nothing found." : out.join("\n") };
    },
  }),

  tool({
    name: "sick_days",
    description:
      "Mark days as sick: a doctor's appointment, a cold, recovery. A sick day is leave in its own colour (yellow): nothing is due, it neither counts nor breaks the streak, and before August it is one of the three days off already in his plan (the work it held waits in order; the day after it still holds four hours). Set ends_cap to true when he says these are the last days he needs the low work cap. Only when he tells you; never guess the dates.",
    input: z.object({
      from: dayString.describe("First sick day"),
      to: dayString.describe("Last sick day (the same as from for one day)"),
      reason: z.string().min(2).max(200).describe("In a few words: A cold, Doctor's appointment"),
      ends_cap: z.boolean().optional().describe("True when the low work cap ends with these days"),
    }),
    async run({ admin, userId }, input) {
      const marked = await markSick(admin, userId, { from: input.from, to: input.to, reason: input.reason, endsCap: input.ends_cap });
      if ("error" in marked) return { result: marked.error, isError: true };
      return {
        result: `Marked. ${marked.summary}.`,
        action: action("sick_days", marked.summary, { type: "sick", id: marked.id, ...(marked.previousCap !== undefined ? { previousCap: marked.previousCap } : {}) }),
      };
    },
  }),

  tool({
    name: "update_settings",
    description: "Change how you behave: how many unprompted lines a day, quiet hours, whether you speak aloud.",
    input: z.object({
      butler_nudges_per_day: z.number().int().min(0).max(60).optional(),
      butler_voice: z.boolean().optional(),
      quiet_start: z.string().regex(/^\d{1,2}:\d{2}$/).optional(),
      quiet_end: z.string().regex(/^\d{1,2}:\d{2}$/).optional(),
    }),
    async run({ admin, userId }, input) {
      const { data: before } = await admin.from("settings").select("*").eq("user_id", userId).maybeSingle();
      if (!before) return { result: "No settings row.", isError: true };
      const toMin = (hhmm: string) => {
        const [h, m] = hhmm.split(":").map(Number);
        return Math.min(1440, h * 60 + m);
      };
      const change = {
        ...(input.butler_nudges_per_day !== undefined ? { butler_nudges_per_day: input.butler_nudges_per_day } : {}),
        ...(input.butler_voice !== undefined ? { butler_voice: input.butler_voice } : {}),
        ...(input.quiet_start ? { quiet_start_min: toMin(input.quiet_start) } : {}),
        ...(input.quiet_end ? { quiet_end_min: toMin(input.quiet_end) } : {}),
      };
      if (Object.keys(change).length === 0) return { result: "Nothing to change." };
      const { error } = await admin.from("settings").update(change).eq("user_id", userId);
      if (error) return { result: "Could not change it.", isError: true };
      const previous = Object.fromEntries(Object.keys(change).map((k) => [k, (before as Record<string, Json>)[k]]));
      return {
        result: "Changed.",
        action: action("update_settings", `Changed ${Object.keys(change).join(", ").replace(/_/g, " ")}`, {
          type: "restore",
          table: "settings",
          id: userId,
          values: previous,
        }),
      };
    },
  }),

  tool({
    name: "time_left_today",
    description: "Minutes until a clock time today, and what is still on the task list, for planning the rest of the day.",
    input: z.object({ until: z.string().regex(/^\d{1,2}:\d{2}$/) }),
    async run({ now }, input) {
      const [h, m] = input.until.split(":").map(Number);
      const minutes = h * 60 + m - minutesOfDay(now);
      return { result: minutes > 0 ? `${minutes} minutes until ${input.until}.` : `${input.until} has passed.` };
    },
  }),
];

export const BUTLER_TOOLS = TOOLS;

export function toolByName(name: string): ToolDef<z.ZodType> | undefined {
  return TOOLS.find((t) => t.name === name);
}

/** The tools' input shapes as JSON Schema, for Claude and for Gemini. */
export function toolSchemas(): Array<{ name: string; description: string; schema: Record<string, unknown> }> {
  return TOOLS.map((t) => {
    const schema = z.toJSONSchema(t.input, { io: "input" }) as Record<string, unknown>;
    delete schema.$schema;
    return { name: t.name, description: t.description, schema };
  });
}

/** Runs one tool call from the model, validating its input first. */
export async function runTool(ctx: ToolContext, name: string, input: unknown): Promise<ToolResult> {
  const def = toolByName(name);
  if (!def) return { result: `There is no tool called ${name}.`, isError: true };
  const parsed = def.input.safeParse(input ?? {});
  if (!parsed.success) return { result: `Bad input: ${z.prettifyError(parsed.error)}`, isError: true };
  try {
    return await def.run(ctx, parsed.data);
  } catch (cause) {
    console.error(`Butler tool ${name} failed`, cause);
    return { result: `The ${name} tool failed.`, isError: true };
  }
}

/** Puts back what an action changed. */
export async function undoAction(admin: Admin, userId: string, undo: Undo): Promise<boolean> {
  if (undo.type === "sick") {
    await unmarkSick(admin, userId, undo.id, undo.previousCap);
    return true;
  }
  if (undo.type === "day_ops") {
    await undoButlerDay(admin, userId, undo.ops);
    return true;
  }
  if (undo.type === "cancel_push") {
    await cancelPushes(admin, "reminder", undo.id);
    const { error } = await admin
      .from("scheduled_pushes")
      .update({ cancelled_at: nowIso() })
      .eq("user_id", userId)
      .eq("id", undo.id)
      .is("sent_at", null);
    return !error;
  }
  if (undo.type === "delete") {
    const { error } = await admin.from(undo.table).delete().eq("user_id", userId).in("id", undo.ids);
    return !error;
  }
  if (undo.table === "settings") {
    const { error } = await admin.from("settings").update(undo.values as never).eq("user_id", userId);
    return !error;
  }
  const table = undo.table as Exclude<UndoTable, "settings">;
  const { error } = await admin.from(table).update(undo.values as never).eq("user_id", userId).eq("id", undo.id);
  return !error;
}
