import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/db/types";

/** Before any clear: long before 1826, so every message counts. */
const EVER = "2000-01-01T00:00:00Z";

/**
 * Where Butler's conversation starts: messages before the last
 * "Clear the conversation" are no longer shown or read by him. They are not
 * deleted, and the export still has them.
 */
export async function clearedAt(db: SupabaseClient<Database>, userId: string): Promise<string> {
  const { data } = await db.from("settings").select("*").eq("user_id", userId).maybeSingle();
  return data?.butler_cleared_at ?? EVER;
}
