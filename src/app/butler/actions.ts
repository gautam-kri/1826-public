"use server";

import { revalidatePath } from "next/cache";

import { z } from "zod";

import { nowIso } from "@/lib/clock";
import { clearedAt } from "@/lib/butler/history";
import { createClient } from "@/lib/db/server";

/**
 * The Butler page's writes: memories, the timetable, Butler's own settings.
 * The conversation itself goes through /api/butler/chat.
 */

export interface ActionResult {
  error?: string;
}

export interface ButlerMessageView {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string | null;
  proactive: boolean;
  event: string | null;
  actions: Array<{ id: string; tool: string; summary: string; undo: unknown; undone?: boolean }>;
}

async function signedIn() {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  return user ? { db, userId: user.id } : null;
}

/** The latest of the conversation, oldest first, for the dock and the page. */
export async function butlerRecent(limit = 40): Promise<ButlerMessageView[]> {
  const session = await signedIn();
  if (!session) return [];
  const since = await clearedAt(session.db, session.userId);
  const { data } = await session.db
    .from("butler_messages")
    .select("id, role, content, created_at, proactive, event, actions")
    .gt("created_at", since)
    .order("created_at", { ascending: false })
    .limit(Math.max(1, Math.min(200, limit)));
  return (data ?? [])
    .reverse()
    .map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      createdAt: m.created_at,
      proactive: m.proactive,
      event: m.event,
      actions: Array.isArray(m.actions) ? (m.actions as unknown as ButlerMessageView["actions"]) : [],
    }));
}

const memorySchema = z.object({
  kind: z.enum(["instruction", "fact", "preference", "person", "event"]),
  content: z.string().trim().min(3, "Say a little more.").max(1000),
});

export async function addMemory(input: z.input<typeof memorySchema>): Promise<ActionResult> {
  const parsed = memorySchema.safeParse(input);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  const session = await signedIn();
  if (!session) return { error: "Not signed in." };
  const { error } = await session.db.from("butler_memories").insert({
    user_id: session.userId,
    kind: parsed.data.kind,
    content: parsed.data.content,
    pinned: parsed.data.kind === "instruction",
  });
  if (error) return { error: "Could not save it." };
  revalidatePath("/butler");
  return {};
}

export async function deleteMemory(id: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown memory." };
  const session = await signedIn();
  if (!session) return { error: "Not signed in." };
  const { error } = await session.db.from("butler_memories").delete().eq("id", id);
  if (error) return { error: "Could not delete it." };
  revalidatePath("/butler");
  return {};
}

export async function pinMemory(id: string, pinned: boolean): Promise<ActionResult> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown memory." };
  const session = await signedIn();
  if (!session) return { error: "Not signed in." };
  const { error } = await session.db.from("butler_memories").update({ pinned, updated_at: nowIso() }).eq("id", id);
  if (error) return { error: "Could not change it." };
  revalidatePath("/butler");
  return {};
}

/**
 * Clears the conversation from view: Butler and the page read only what
 * comes after now. Nothing is deleted; the export keeps every message, and
 * what he remembers stays.
 */
export async function clearConversation(): Promise<ActionResult> {
  const session = await signedIn();
  if (!session) return { error: "Not signed in." };
  const { error } = await session.db.from("settings").update({ butler_cleared_at: nowIso() }).eq("user_id", session.userId);
  if (error) return { error: "Could not clear it." };
  revalidatePath("/butler");
  return {};
}

const settingsSchema = z.object({
  enabled: z.boolean(),
  nudgesPerDay: z.number().int().min(0).max(60),
  cap: z.number().int().min(0).max(20_000),
  voice: z.boolean(),
  attendanceMinPct: z.number().int().min(0).max(100),
});

export async function saveButlerSettings(input: z.input<typeof settingsSchema>): Promise<ActionResult> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  const session = await signedIn();
  if (!session) return { error: "Not signed in." };
  const s = parsed.data;
  const { error } = await session.db
    .from("settings")
    .update({
      butler_enabled: s.enabled,
      butler_nudges_per_day: s.nudgesPerDay,
      butler_cap: s.cap,
      butler_voice: s.voice,
      attendance_min_pct: s.attendanceMinPct,
    })
    .eq("user_id", session.userId);
  if (error) return { error: "Could not save Butler's settings." };
  revalidatePath("/butler");
  return {};
}

const classSchema = z.object({
  course: z.string().trim().min(1, "Which course?").max(40),
  title: z.string().trim().max(120).default(""),
  room: z.string().trim().max(60).default(""),
  weekday: z.number().int().min(1).max(7),
  startMin: z.number().int().min(0).max(1439),
  endMin: z.number().int().min(1).max(1440),
});

export async function addClass(input: z.input<typeof classSchema>): Promise<ActionResult> {
  const parsed = classSchema.safeParse(input);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  if (parsed.data.endMin <= parsed.data.startMin) return { error: "A class must end after it starts." };
  const session = await signedIn();
  if (!session) return { error: "Not signed in." };
  const c = parsed.data;
  const { error } = await session.db.from("classes").insert({
    user_id: session.userId,
    course: c.course,
    title: c.title || null,
    room: c.room || null,
    weekday: c.weekday,
    start_min: c.startMin,
    end_min: c.endMin,
  });
  if (error) return { error: "Could not add the class." };
  revalidatePath("/butler");
  return {};
}

export async function deleteClass(id: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown class." };
  const session = await signedIn();
  if (!session) return { error: "Not signed in." };
  const { error } = await session.db.from("classes").delete().eq("id", id);
  if (error) return { error: "Could not remove the class." };
  revalidatePath("/butler");
  return {};
}
