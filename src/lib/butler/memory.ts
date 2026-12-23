import "server-only";

import { z } from "zod";

import { callJson } from "@/lib/ai/gemini";
import { OWNER } from "@/config/owner";
import { now as clockNow, nowIso } from "@/lib/clock";
import { formatLocal } from "@/lib/engine/dates";
import type { createAdminClient } from "@/lib/db/admin";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * Butler's memory: what its owner has told it to always do, and what it
 * has learnt about him. Instructions go into every reply and every line;
 * facts are looked up by what is being talked about, newest first. All of it
 * is listed on /butler, where any of it can be pinned or deleted.
 */

export type MemoryKind = "instruction" | "fact" | "preference" | "person" | "event";

export interface Memory {
  id: string;
  kind: MemoryKind;
  content: string;
  pinned: boolean;
  createdAt: string | null;
}

function toMemory(row: { id: string; kind: MemoryKind; content: string; pinned: boolean; created_at: string | null }): Memory {
  return { id: row.id, kind: row.kind, content: row.content, pinned: row.pinned, createdAt: row.created_at };
}

/** Saves one memory, unless the same thing is already known. Returns its id. */
export async function remember(
  admin: Admin,
  userId: string,
  input: { kind: MemoryKind; content: string; sourceMessageId?: string | null; pinned?: boolean },
): Promise<{ id: string; existed: boolean } | null> {
  const content = input.content.trim().replace(/\s+/g, " ").slice(0, 1000);
  if (!content) return null;

  const { data: same } = await admin
    .from("butler_memories")
    .select("id")
    .eq("user_id", userId)
    .ilike("content", content.replace(/[%_]/g, (c) => `\\${c}`))
    .limit(1)
    .maybeSingle();
  if (same) return { id: same.id, existed: true };

  const { data, error } = await admin
    .from("butler_memories")
    .insert({
      user_id: userId,
      kind: input.kind,
      content,
      pinned: input.pinned ?? input.kind === "instruction",
      source_message_id: input.sourceMessageId ?? null,
    })
    .select("id")
    .single();
  return error || !data ? null : { id: data.id, existed: false };
}

/** Memories about a query, for "forget that" and for the context. */
export async function searchMemories(admin: Admin, userId: string, query: string, limit = 10): Promise<Memory[]> {
  const words = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .slice(0, 12);
  if (words.length === 0) return [];

  const { data } = await admin
    .from("butler_memories")
    .select("id, kind, content, pinned, created_at")
    .eq("user_id", userId)
    .textSearch("search", words.join(" | "), { config: "english" })
    .order("created_at", { ascending: false })
    .limit(limit);
  return (data ?? []).map(toMemory);
}

/**
 * What goes into a reply: every instruction and pinned memory, the facts that
 * match what he just said, and the most recent others.
 */
export async function recall(admin: Admin, userId: string, query: string): Promise<Memory[]> {
  const [pinnedRes, recentRes, matching] = await Promise.all([
    admin
      .from("butler_memories")
      .select("id, kind, content, pinned, created_at")
      .eq("user_id", userId)
      .or("pinned.eq.true,kind.eq.instruction")
      .order("created_at", { ascending: false })
      .limit(40),
    admin
      .from("butler_memories")
      .select("id, kind, content, pinned, created_at")
      .eq("user_id", userId)
      .eq("pinned", false)
      .neq("kind", "instruction")
      .order("created_at", { ascending: false })
      .limit(12),
    searchMemories(admin, userId, query, 12),
  ]);

  const seen = new Set<string>();
  const out: Memory[] = [];
  for (const m of [...(pinnedRes.data ?? []).map(toMemory), ...matching, ...(recentRes.data ?? []).map(toMemory)]) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    out.push(m);
  }

  if (matching.length > 0) {
    await admin
      .from("butler_memories")
      .update({ last_used_at: nowIso() })
      .in(
        "id",
        matching.map((m) => m.id),
      );
  }
  return out;
}

export function memoryBlock(memories: Memory[]): string {
  if (memories.length === 0) return "Nothing remembered yet.";
  const label: Record<MemoryKind, string> = {
    instruction: "Instruction",
    fact: "Fact",
    preference: "Preference",
    person: "Person",
    event: "Date",
  };
  return memories.map((m) => `- [${label[m.kind]}${m.pinned ? ", pinned" : ""}] ${m.content}`).join("\n");
}

const EXTRACT = z.object({
  memories: z
    .array(
      z.object({
        kind: z.enum(["instruction", "fact", "preference", "person", "event"]),
        content: z.string().trim().min(3).max(300),
      }),
    )
    .max(5)
    .default([]),
});

const EXTRACT_SYSTEM = `You keep the long-term memory of a personal assistant for ${OWNER.firstName}, ${OWNER.about}.

From what ${OWNER.firstName} just said, pick out only things worth remembering for weeks or months:
- instruction: how he wants the assistant to behave from now on ("don't message me before 9", "call me sir", "stop reminding me about go on Sundays").
- preference: a lasting like, dislike or habit ("prefers studying at night", "hates mornings").
- fact: a lasting fact about his life ("lives above a bakery", "his drawing table faces north").
- person: someone in his life and who they are ("Ottoline is his survey partner").
- event: a dated thing to remember ("the League final is on 10 October").

Write each as one short third-person sentence that makes sense on its own, with dates written out. Skip anything temporary (what he is doing right now, today's plan, a one-off question), anything already listed as known, and anything the assistant said rather than ${OWNER.firstName}. Most messages contain nothing worth keeping: return an empty list then.

Return JSON: {"memories":[{"kind":"instruction|fact|preference|person|event","content":string}]}`;

/**
 * After a reply: anything lasting in what he said becomes a memory. Run
 * after the response is sent; it never holds up the conversation.
 */
export async function extractMemories(
  admin: Admin,
  userId: string,
  userText: string,
  messageId: string | null,
  known: Memory[],
): Promise<number> {
  if (userText.trim().length < 12) return 0;
  try {
    const result = await callJson(
      EXTRACT,
      EXTRACT_SYSTEM,
      `Already known:\n${memoryBlock(known.slice(0, 40))}\n\nToday is ${formatLocal(clockNow(), { weekday: "long", day: "numeric", month: "long", year: "numeric" })}.\n\n${OWNER.firstName} said:\n${userText.slice(0, 3000)}`,
    );
    let saved = 0;
    for (const m of result.memories) {
      const done = await remember(admin, userId, { kind: m.kind, content: m.content, sourceMessageId: messageId });
      if (done && !done.existed) saved += 1;
    }
    return saved;
  } catch {
    return 0;
  }
}
