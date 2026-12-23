"use server";

import { revalidatePath } from "next/cache";

import { z } from "zod";

import { nowIso } from "@/lib/clock";
import { addOwnTask, bumpPlan, tickTask, type TickResult } from "@/lib/db/today";
import { createClient } from "@/lib/db/server";
import { inWindow, localDay } from "@/lib/engine/dates";

/**
 * Writes from the Today tab. The AI never writes here: what it proposed
 * (a judged task, a leave memo) arrives as plain values and is checked again.
 */

function refresh() {
  revalidatePath("/today");
  revalidatePath("/now");
  revalidatePath("/goals");
  revalidatePath("/rank");
}

async function owner() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

const tickSchema = z.object({
  id: z.uuid(),
  done: z.boolean(),
  value: z.number().finite().min(-1_000_000).max(1_000_000).nullable().optional(),
});

/** Tick a task, untick it, or enter its number. */
export async function tick(input: z.input<typeof tickSchema>): Promise<TickResult> {
  const parsed = tickSchema.safeParse(input);
  if (!parsed.success) return { error: "That tick did not make sense." };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const result = await tickTask(supabase, user.id, parsed.data.id, { done: parsed.data.done, value: parsed.data.value });
  refresh();
  return result;
}

const effectSchema = z.object({
  goalId: z.uuid().optional(),
  minutes: z.number().min(0).max(1440).optional(),
  units: z.number().min(-10_000).max(10_000).optional(),
  value: z.number().finite().optional(),
  counter: z.string().max(60).optional(),
  amount: z.number().min(-10_000).max(10_000).optional(),
});

const addSchema = z.object({
  title: z.string().trim().min(1, "Say what it is.").max(200),
  details: z.string().max(4000).nullable().optional(),
  substeps: z.array(z.string().max(300)).max(12).optional(),
  goalId: z.uuid().nullable().optional(),
  minutes: z.number().int().min(0).max(600),
  startMin: z.number().int().min(0).max(1439).nullable().optional(),
  effects: z.array(effectSchema).max(8).optional(),
  done: z.boolean().default(false),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

/** Something for today, or something already done today, under a goal if it serves one. */
export async function addTask(input: z.input<typeof addSchema>): Promise<{ error?: string; id?: string; xp?: number }> {
  const parsed = addSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "That could not be added." };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const day = parsed.data.day ?? localDay();
  if (!inWindow(day)) return { error: "Outside 1826." };
  const result = await addOwnTask(supabase, user.id, day, {
    title: parsed.data.title,
    details: parsed.data.details,
    substeps: parsed.data.substeps,
    goalId: parsed.data.goalId,
    minutes: parsed.data.minutes,
    startMin: parsed.data.startMin,
    effects: parsed.data.effects,
    done: parsed.data.done,
  });
  // A task without a time is fitted into the day the next time it is laid out.
  if (!parsed.data.startMin && !parsed.data.done) await bumpPlan(supabase, user.id);
  refresh();
  return result;
}

/** Take one of his own tasks off the list. */
export async function removeTask(id: string): Promise<{ error?: string }> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown task." };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { data: task } = await supabase.from("day_tasks").select("source, ref, done_at, carried_from").eq("user_id", user.id).eq("id", id).maybeSingle();
  if (!task) return { error: "That task is gone." };
  if (task.done_at) return { error: "Untick it first." };
  if (task.source !== "manual" && task.source !== "butler" && !task.carried_from) return { error: "Only your own tasks, or ones carried over, can be removed." };
  // Gone for good: the copies left on earlier days stop coming back.
  await supabase.from("day_tasks").update({ dismissed_at: nowIso() }).eq("user_id", user.id).eq("source", task.source).eq("ref", task.ref).is("done_at", null);
  const { error } = await supabase.from("day_tasks").delete().eq("user_id", user.id).eq("id", id);
  if (error) return { error: "Could not remove it." };
  refresh();
  return {};
}

export async function setSound(on: boolean): Promise<void> {
  const { supabase, user } = await owner();
  if (!user) return;
  await supabase.from("settings").update({ sound_on: on }).eq("user_id", user.id);
}
