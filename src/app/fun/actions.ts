"use server";

import { revalidatePath } from "next/cache";

import { z } from "zod";

import { createClient } from "@/lib/db/server";
import { localDay } from "@/lib/engine/dates";
import type { Json } from "@/lib/db/types";

/**
 * The Fun tab: things to do and things done, with their sub-things,
 * descriptions and links. He adds and ticks them here.
 */

export interface FunResult {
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
  revalidatePath("/fun");
  // The travel goal is the Fun tab maxed out.
  revalidatePath("/goals", "layout");
  revalidatePath("/now");
  revalidatePath("/rank");
}

const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((s) => (s ? s : null));

const linkSchema = z.object({
  label: z.string().trim().min(1).max(40),
  url: z.url({ protocol: /^https?$/ }).max(800),
});

const funFields = z.object({
  title: z.string().trim().min(1, "Give it a name.").max(160),
  description: nullableText(4000),
  links: z.array(linkSchema).max(12),
  startDay: z.iso.date().nullable(),
  endDay: z.iso.date().nullable(),
});

export type FunFields = z.input<typeof funFields>;

function columns(f: z.output<typeof funFields>) {
  const [start, end] = f.startDay && f.endDay && f.endDay < f.startDay ? [f.endDay, f.startDay] : [f.startDay, f.endDay];
  return { title: f.title, description: f.description, links: f.links as Json, start_day: start, end_day: end ?? start };
}

export async function addFun(parentId: string | null, input: FunFields): Promise<FunResult> {
  if (parentId !== null && !z.uuid().safeParse(parentId).success) return { error: "Unknown item." };
  const parsed = funFields.safeParse(input);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { data: last } = await supabase.from("fun_items").select("sort").eq("user_id", user.id).order("sort", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = await supabase
    .from("fun_items")
    .insert({ user_id: user.id, parent_id: parentId, ...columns(parsed.data), sort: (last?.sort ?? 0) + 1 })
    .select("id")
    .single();
  if (error || !data) return { error: "Could not add it." };
  refresh();
  return { id: data.id };
}

export async function saveFun(id: string, input: FunFields): Promise<FunResult> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown item." };
  const parsed = funFields.safeParse(input);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { error } = await supabase.from("fun_items").update(columns(parsed.data)).eq("user_id", user.id).eq("id", id);
  if (error) return { error: "Could not save it." };
  refresh();
  return { id };
}

/** Ticked: done today (or the day it ended, for a trip with dates). Unticked: still to do. */
export async function setFunDone(id: string, done: boolean): Promise<FunResult> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown item." };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { data: item } = await supabase.from("fun_items").select("end_day").eq("user_id", user.id).eq("id", id).maybeSingle();
  if (!item) return { error: "That is gone." };
  const today = localDay();
  const on = item.end_day && item.end_day <= today ? item.end_day : today;
  const { error } = await supabase
    .from("fun_items")
    .update(done ? { done_on: on } : { done_on: null, note: null })
    .eq("user_id", user.id)
    .eq("id", id);
  if (error) return { error: "Could not save that." };
  refresh();
  return {};
}

export async function deleteFun(id: string): Promise<FunResult> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown item." };
  const { supabase, user } = await owner();
  if (!user) return { error: "Not signed in." };
  const { error } = await supabase.from("fun_items").delete().eq("user_id", user.id).eq("id", id);
  if (error) return { error: "Could not delete it." };
  refresh();
  return {};
}
