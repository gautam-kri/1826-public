import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { nowIso } from "@/lib/clock";
import type { Database } from "@/lib/db/types";

type Db = SupabaseClient<Database>;

/**
 * Pushes at a set minute, sent by /api/cron/minute. Anything that must arrive
 * on time — a reminder Butler was asked for, a class
 * about to start — goes here rather than waiting for the 15-minute tick.
 */

export interface ScheduledPush {
  userId: string;
  fireAt: Date;
  kind: string;
  ref?: string | null;
  title: string;
  body: string;
  url?: string;
  /** Butler says it aloud on the laptop and phone apps too. */
  speak?: boolean;
}

export async function schedulePush(db: Db, push: ScheduledPush): Promise<string | null> {
  const { data, error } = await db
    .from("scheduled_pushes")
    .insert({
      user_id: push.userId,
      fire_at: push.fireAt.toISOString(),
      kind: push.kind,
      ref: push.ref ?? null,
      title: push.title.slice(0, 120),
      body: push.body.slice(0, 600),
      url: push.url ?? "/now",
      speak: push.speak ?? true,
    })
    .select("id")
    .single();
  return error ? null : data.id;
}

/** Cancels whatever is still waiting for this kind and ref. */
export async function cancelPushes(db: Db, kind: string, ref: string): Promise<void> {
  await db
    .from("scheduled_pushes")
    .update({ cancelled_at: nowIso() })
    .eq("kind", kind)
    .eq("ref", ref)
    .is("sent_at", null)
    .is("cancelled_at", null);
}
