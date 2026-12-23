import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { bumpPlan, materializeDay } from "@/lib/db/today";
import type { Database, Json } from "@/lib/db/types";
import { inWindow, localDay, type DayString } from "@/lib/engine/dates";

type Db = SupabaseClient<Database>;

/**
 * Sick days: leave for a cold, a bad back, recovery, in its own
 * colour. Marked as the end of a low work cap, they also tell the cap when to
 * start climbing back. Used by Butler's tool and by Tell Butler on Today; each
 * comes back with what to undo.
 */
export interface Marked {
  id: string;
  /** settings.work_cap before a date was written into it, when it was. */
  previousCap?: Json | null;
  summary: string;
}

export async function markSick(
  db: Db,
  userId: string,
  input: { from: DayString; to: DayString; reason: string; endsCap?: boolean },
): Promise<Marked | { error: string }> {
  if (input.to < input.from) return { error: "The last day comes before the first." };
  if (!inWindow(input.from) || !inWindow(input.to)) return { error: "Those days are outside 1826." };
  const reason = input.reason.trim().slice(0, 300) || "Sick";
  const { data: row, error } = await db
    .from("vacations")
    .insert({ user_id: userId, start_day: input.from, end_day: input.to, reason, kind: "sick" })
    .select("id")
    .single();
  if (error || !row) return { error: "Could not mark those days." };

  const out: Marked = { id: row.id, summary: `Sick: ${input.from === input.to ? input.from : `${input.from} to ${input.to}`}, ${reason}` };
  if (input.endsCap) {
    const { data: settings } = await db.from("settings").select("*").eq("user_id", userId).maybeSingle();
    const cap = settings?.work_cap;
    if (cap && typeof cap === "object" && !Array.isArray(cap)) {
      await db.from("settings").update({ work_cap: { ...cap, until: input.from } }).eq("user_id", userId);
      out.previousCap = cap;
      out.summary += "; the work cap climbs back once they are over";
    }
  }

  // Laid out again: a sick day has nothing due, and the cap may have moved.
  await bumpPlan(db, userId);
  const today = localDay();
  if (input.from <= today && today <= input.to) await materializeDay(db, userId, today, { force: true });
  return out;
}

export async function unmarkSick(db: Db, userId: string, id: string, previousCap?: Json | null): Promise<void> {
  await db.from("vacations").delete().eq("user_id", userId).eq("id", id).eq("kind", "sick");
  if (previousCap !== undefined) await db.from("settings").update({ work_cap: previousCap }).eq("user_id", userId);
  await bumpPlan(db, userId);
}
