"use server";

import { revalidatePath } from "next/cache";

import { z } from "zod";

import { nowIso } from "@/lib/clock";
import { LAST_DATE } from "@/lib/constants";
import { createClient } from "@/lib/db/server";
import { bumpPlan } from "@/lib/db/today";
import type { Json } from "@/lib/db/types";
import { localDay } from "@/lib/engine/dates";

/**
 * Editing the plan : goals, the watch list, routines, the shape of
 * the day, campaigns and the canteen menu. Everything shown elsewhere is display
 * only; this is where it changes. Every input is checked again here.
 */

export interface LifeResult {
  error?: string;
  id?: string;
}

async function owner() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

function refresh() {
  revalidatePath("/goals", "layout");
  revalidatePath("/today");
  revalidatePath("/now");
  revalidatePath("/fun");
  revalidatePath("/rank");
  revalidatePath("/settings", "layout");
}

const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((s) => (s ? s : null));

// ---- Goals --------------------------------------------------------------------------

const goalFields = z.object({
  title: z.string().trim().min(1, "Give it a title.").max(160),
  tagline: nullableText(300),
  description: nullableText(4000),
  quote: nullableText(600),
  model: z.enum(["checklist", "count", "metric", "effort", "meter", "fun", "done"]),
  unit: nullableText(40),
  startValue: z.number().finite().nullable(),
  targetValue: z.number().finite().nullable(),
  currentValue: z.number().finite().nullable(),
  estHours: z.number().positive().max(100_000).nullable(),
  weight: z.number().min(0).max(100),
  status: z.enum(["active", "reserve", "paused", "done"]),
  endDate: z.iso.date().nullable(),
});

export type GoalFields = z.input<typeof goalFields>;

function goalColumns(f: z.output<typeof goalFields>) {
  return {
    title: f.title,
    tagline: f.tagline,
    description: f.description,
    quote: f.quote,
    model: f.model,
    unit: f.unit,
    start_value: f.startValue,
    target_value: f.targetValue,
    current_value: f.currentValue,
    est_hours: f.estHours,
    weight: f.weight,
    status: f.status,
    end_date: f.endDate && f.endDate <= LAST_DATE ? f.endDate : null,
  };
}

export async function saveGoal(id: string, input: GoalFields): Promise<LifeResult> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown goal." };
  const parsed = goalFields.safeParse(input);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };

  const { data: before } = await supabase.from("life_goals").select("status, done_at").eq("user_id", user.id).eq("id", id).maybeSingle();
  if (!before) return { error: "That goal is gone." };
  const done = parsed.data.status === "done";
  const { error } = await supabase
    .from("life_goals")
    .update({ ...goalColumns(parsed.data), done_at: done ? (before.done_at ?? nowIso()) : null })
    .eq("user_id", user.id)
    .eq("id", id);
  if (error) return { error: "Could not save the goal." };
  refresh();
  return { id };
}

export async function addGoal(parentId: string | null, category: "main" | "career" | "vault", input: GoalFields): Promise<LifeResult> {
  if (parentId !== null && !z.uuid().safeParse(parentId).success) return { error: "Unknown goal." };
  if (!["main", "career", "vault"].includes(category)) return { error: "Unknown section." };
  const parsed = goalFields.safeParse(input);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };

  let sectionOf: "main" | "career" | "vault" = category;
  if (parentId) {
    const { data: parent } = await supabase.from("life_goals").select("category").eq("user_id", user.id).eq("id", parentId).maybeSingle();
    if (!parent) return { error: "That goal is gone." };
    sectionOf = parent.category;
  }
  const { data: last } = await supabase.from("life_goals").select("sort").eq("user_id", user.id).order("sort", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await supabase
    .from("life_goals")
    .insert({
      user_id: user.id,
      parent_id: parentId,
      category: sectionOf,
      ...goalColumns(parsed.data),
      done_at: parsed.data.status === "done" ? nowIso() : null,
      sort: (last?.sort ?? 0) + 1,
    })
    .select("id")
    .single();
  if (error || !data) return { error: "Could not add the goal." };
  refresh();
  return { id: data.id };
}

/** Several subgoals at once: what the breakdown proposed and he kept. */
const breakdownRows = z
  .array(
    z.object({
      title: z.string().trim().min(1).max(160),
      model: z.enum(["count", "effort", "metric"]),
      unit: nullableText(40),
      target: z.number().finite().nullable(),
      estHours: z.number().positive().max(100_000).nullable(),
      weight: z.number().min(0.25).max(5),
    }),
  )
  .min(1)
  .max(15);

export async function addSubgoals(parentId: string, rows: z.input<typeof breakdownRows>): Promise<LifeResult> {
  if (!z.uuid().safeParse(parentId).success) return { error: "Unknown goal." };
  const parsed = breakdownRows.safeParse(rows);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { data: parent } = await supabase.from("life_goals").select("category, status, model").eq("user_id", user.id).eq("id", parentId).maybeSingle();
  if (!parent) return { error: "That goal is gone." };
  const { data: last } = await supabase.from("life_goals").select("sort").eq("user_id", user.id).order("sort", { ascending: false }).limit(1).maybeSingle();
  const base = (last?.sort ?? 0) + 1;
  const { error } = await supabase.from("life_goals").insert(
    parsed.data.map((r, i) => ({
      user_id: user.id,
      parent_id: parentId,
      category: parent.category,
      title: r.title,
      model: r.model,
      unit: r.unit,
      target_value: r.target,
      est_hours: r.estHours,
      weight: r.weight,
      status: parent.status === "reserve" ? ("reserve" as const) : ("active" as const),
      sort: base + i,
    })),
  );
  if (error) return { error: "Could not add them." };
  // A goal made of parts is measured by its parts.
  if (parent.model !== "checklist") await supabase.from("life_goals").update({ model: "checklist" }).eq("user_id", user.id).eq("id", parentId);
  refresh();
  return {};
}

export async function deleteGoal(id: string): Promise<LifeResult> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown goal." };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { error } = await supabase.from("life_goals").delete().eq("user_id", user.id).eq("id", id);
  if (error) return { error: "Could not delete it." };
  await bumpPlan(supabase, user.id);
  refresh();
  return {};
}

/** Move a goal up or down among its siblings. */
export async function moveGoal(id: string, direction: -1 | 1): Promise<LifeResult> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown goal." };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { data: me } = await supabase.from("life_goals").select("id, parent_id, category, sort").eq("user_id", user.id).eq("id", id).maybeSingle();
  if (!me) return { error: "That goal is gone." };
  let query = supabase.from("life_goals").select("id, sort").eq("user_id", user.id).eq("category", me.category);
  query = me.parent_id ? query.eq("parent_id", me.parent_id) : query.is("parent_id", null);
  const { data: siblings } = await query.order("sort").order("id");
  const list = siblings ?? [];
  const at = list.findIndex((s) => s.id === id);
  const other = list[at + direction];
  if (at < 0 || !other) return {};
  // Swap, giving equal sorts distinct values first.
  const mine = me.sort === other.sort ? other.sort + direction : other.sort;
  await supabase.from("life_goals").update({ sort: mine }).eq("user_id", user.id).eq("id", id);
  await supabase.from("life_goals").update({ sort: me.sort }).eq("user_id", user.id).eq("id", other.id);
  refresh();
  return {};
}

/**
 * A reading for a measured goal (a chess rating, a typing speed): kept as an
 * event so it beats anything older, and as the start of the bar if there was none.
 */
export async function setReading(id: string, value: number): Promise<LifeResult> {
  if (!z.uuid().safeParse(id).success || !Number.isFinite(value)) return { error: "That is not a number." };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { data: goal } = await supabase.from("life_goals").select("start_value").eq("user_id", user.id).eq("id", id).maybeSingle();
  if (!goal) return { error: "That goal is gone." };
  await supabase
    .from("life_goals")
    .update({ current_value: value, ...(goal.start_value === null ? { start_value: value } : {}) })
    .eq("user_id", user.id)
    .eq("id", id);
  const { error } = await supabase.from("progress_events").insert({ user_id: user.id, goal_id: id, day: localDay(), value, note: "Set in Settings" });
  if (error) return { error: "Could not save the reading." };
  refresh();
  return {};
}

// ---- The watch list -------------------------------------------------------------------

/** Watched it all (or not): a film or a whole series. */
export async function setWatched(id: string, watched: boolean): Promise<LifeResult> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown title." };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { error } = await supabase
    .from("life_goals")
    .update(watched ? { status: "done", done_at: nowIso() } : { status: "reserve", done_at: null, current_value: 0 })
    .eq("user_id", user.id)
    .eq("id", id);
  if (error) return { error: "Could not save that." };
  refresh();
  return {};
}

/** Episodes watched so far, all told: what the app logged plus the rest. */
export async function setEpisodes(id: string, watched: number, logged: number): Promise<LifeResult> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown title." };
  if (!Number.isInteger(watched) || watched < 0 || watched > 5000) return { error: "That is not an episode count." };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { data: goal } = await supabase.from("life_goals").select("target_value").eq("user_id", user.id).eq("id", id).maybeSingle();
  if (!goal) return { error: "That title is gone." };
  const target = Number(goal.target_value ?? 0);
  const complete = target > 0 && watched >= target;
  const { error } = await supabase
    .from("life_goals")
    .update({
      current_value: Math.max(0, watched - Math.max(0, logged)),
      ...(complete ? { status: "done" as const, done_at: nowIso() } : { status: "reserve" as const, done_at: null }),
    })
    .eq("user_id", user.id)
    .eq("id", id);
  if (error) return { error: "Could not save that." };
  refresh();
  return {};
}

const classicSchema = z.object({
  title: z.string().trim().min(1).max(160),
  kind: z.enum(["movie", "series", "animation"]),
  year: z.number().int().min(1880).max(2100).nullable(),
  episodes: z.number().int().min(1).max(5000),
});

export async function addClassic(input: z.input<typeof classicSchema>): Promise<LifeResult> {
  const parsed = classicSchema.safeParse(input);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { data: list } = await supabase.from("life_goals").select("id").eq("user_id", user.id).eq("key", "vault.classics").maybeSingle();
  if (!list) return { error: "The watch list is not set up yet. Open Goals once." };
  const { data: last } = await supabase.from("life_goals").select("sort").eq("user_id", user.id).order("sort", { ascending: false }).limit(1).maybeSingle();
  const c = parsed.data;
  const { error } = await supabase.from("life_goals").insert({
    user_id: user.id,
    parent_id: list.id,
    category: "vault",
    title: c.title,
    model: "count",
    unit: c.episodes === 1 ? "film" : "episodes",
    target_value: c.episodes,
    status: "reserve",
    meta: { kind: c.kind, ...(c.year ? { year: c.year } : {}) } as Json,
    sort: (last?.sort ?? 0) + 1,
  });
  if (error) return { error: "Could not add it." };
  refresh();
  return {};
}

// ---- Routines ----------------------------------------------------------------------------

const variantSchema = z.object({
  title: z.string().trim().max(160).optional(),
  details: z.string().trim().max(8000).optional(),
  substeps: z.array(z.string().trim().min(1).max(300)).max(20).optional(),
  minutes: z.number().int().min(0).max(600).optional(),
});

const routineFields = z.object({
  title: z.string().trim().min(1, "Give it a title.").max(160),
  details: nullableText(8000),
  substeps: z.array(z.string().trim().min(1).max(300)).max(20),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1, "Pick at least one day.").max(7),
  atMin: z.number().int().min(0).max(1439).nullable(),
  slot: z.enum(["wake", "morning", "midday", "afternoon", "evening", "night", "any"]),
  minutes: z.number().int().min(0).max(600),
  kind: z.enum(["task", "target", "score"]),
  target: z.object({ label: z.string().trim().min(1).max(80), unit: z.string().trim().max(20).optional(), max: z.number().optional(), min: z.number().optional() }).nullable(),
  xp: z.number().int().min(0).max(500).nullable(),
  goalId: z.uuid().nullable(),
  onLeave: z.boolean(),
  active: z.boolean(),
  variants: z.record(z.string().regex(/^[1-7]$/), variantSchema),
});

export type RoutineFields = z.input<typeof routineFields>;

function routineColumns(f: z.output<typeof routineFields>) {
  const variants: Record<string, z.output<typeof variantSchema>> = {};
  for (const [day, v] of Object.entries(f.variants)) {
    const clean = Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined && x !== "" && !(Array.isArray(x) && x.length === 0)));
    if (Object.keys(clean).length > 0 && f.weekdays.includes(Number(day))) variants[day] = clean;
  }
  return {
    title: f.title,
    details: f.details,
    substeps: f.substeps as Json,
    weekdays: [...new Set(f.weekdays)].sort((a, b) => a - b),
    at_min: f.atMin,
    slot: f.slot,
    minutes: f.minutes,
    kind: f.kind,
    target: (f.kind === "task" ? null : f.target) as Json,
    xp: f.xp,
    goal_id: f.goalId,
    on_leave: f.onLeave,
    active: f.active,
    variants: variants as Json,
  };
}

export async function saveRoutine(id: string, input: RoutineFields): Promise<LifeResult> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown routine." };
  const parsed = routineFields.safeParse(input);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { error } = await supabase.from("routines").update(routineColumns(parsed.data)).eq("user_id", user.id).eq("id", id);
  if (error) return { error: "Could not save the routine." };
  await bumpPlan(supabase, user.id);
  refresh();
  return { id };
}

export async function addRoutine(input: RoutineFields): Promise<LifeResult> {
  const parsed = routineFields.safeParse(input);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { data: last } = await supabase.from("routines").select("sort").eq("user_id", user.id).order("sort", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await supabase
    .from("routines")
    .insert({ user_id: user.id, ...routineColumns(parsed.data), sort: (last?.sort ?? 0) + 1 })
    .select("id")
    .single();
  if (error || !data) return { error: "Could not add the routine." };
  await bumpPlan(supabase, user.id);
  refresh();
  return { id: data.id };
}

export async function deleteRoutine(id: string): Promise<LifeResult> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown routine." };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { error } = await supabase.from("routines").delete().eq("user_id", user.id).eq("id", id);
  if (error) return { error: "Could not delete it." };
  await bumpPlan(supabase, user.id);
  refresh();
  return {};
}

// ---- The shape of the day ---------------------------------------------------------------

const dayShape = z.object({
  wakeMin: z.number().int().min(180).max(720),
  sleepMin: z.number().int().min(1200).max(1439),
  kcalTarget: z.number().int().min(1200).max(5000),
  soundOn: z.boolean(),
  useCanteenMenu: z.boolean(),
});

export async function saveDayShape(input: z.input<typeof dayShape>): Promise<LifeResult> {
  const parsed = dayShape.safeParse(input);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const d = parsed.data;
  if (d.sleepMin - d.wakeMin < 14 * 60) return { error: "That leaves less than 14 hours awake. Sleep matters, but so does the day." };
  if (d.sleepMin - d.wakeMin > 17 * 60 + 30) return { error: "That leaves under 6.5 hours of sleep. The plan needs proper sleep." };
  const { error } = await supabase
    .from("settings")
    .update({ wake_min: d.wakeMin, sleep_min: d.sleepMin, kcal_target: d.kcalTarget, sound_on: d.soundOn, use_canteen_menu: d.useCanteenMenu })
    .eq("user_id", user.id);
  if (error) return { error: "Could not save that." };
  await bumpPlan(supabase, user.id);
  refresh();
  return {};
}

export async function stopCampaign(id: string): Promise<LifeResult> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown campaign." };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { error } = await supabase.from("campaigns").update({ status: "stopped" }).eq("user_id", user.id).eq("id", id);
  if (error) return { error: "Could not stop it." };
  // Today's undone session goes with it the next time the day is laid out.
  await bumpPlan(supabase, user.id);
  refresh();
  return {};
}

// ---- The canteen menu ---------------------------------------------------------------------------

const menuSchema = z.record(
  z.string().regex(/^[1-7]$/),
  z.object({
    breakfast: z.array(z.string().trim().min(1).max(120)).max(30),
    lunch: z.array(z.string().trim().min(1).max(120)).max(30),
    snacks: z.array(z.string().trim().min(1).max(120)).max(30),
    dinner: z.array(z.string().trim().min(1).max(120)).max(30),
  }),
);

export async function saveCanteenMenu(menu: z.input<typeof menuSchema>, fileName: string | null): Promise<LifeResult> {
  const parsed = menuSchema.safeParse(menu);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  if (Object.keys(parsed.data).length === 0) return { error: "That menu has no days." };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { error } = await supabase
    .from("canteen_menus")
    .upsert({ user_id: user.id, menu: parsed.data as Json, file_name: fileName?.slice(0, 200) ?? null, uploaded_at: nowIso() }, { onConflict: "user_id" });
  if (error) return { error: "Could not save the menu." };
  await supabase.from("settings").update({ use_canteen_menu: true }).eq("user_id", user.id);
  // Suggestions written for days not yet eaten are from the old menu.
  await supabase.from("day_notes").update({ diet: null }).eq("user_id", user.id).gte("day", localDay());
  refresh();
  return {};
}
