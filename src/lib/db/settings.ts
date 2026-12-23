import type { Tables } from "@/lib/db/types";
import { createClient, getUser } from "@/lib/db/server";

export type SettingsRow = Tables<"settings">;

/** The defaults from 0001_init.sql, repeated here for the self-heal path. */
export const SETTINGS_DEFAULTS = {
  quiet_start_min: 1410,
  quiet_end_min: 480,
  morning_reminder_min: 510,
} as const;

/**
 * The owner's settings, created if they are somehow missing.
 *
 * The seed installs a trigger on auth.users that makes these rows, but an
 * account created before the trigger existed — or one made while the seed had
 * not been pushed — would have none, and every page that reads settings would
 * silently fall back to hard-coded defaults. This makes the row real instead.
 */
export async function ensureSettings(): Promise<SettingsRow | null> {
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();

  const { data: existing } = await supabase.from("settings").select("*").maybeSingle();
  if (existing) return existing;

  const { data: created } = await supabase
    .from("settings")
    .insert({ user_id: user.id, ...SETTINGS_DEFAULTS })
    .select("*")
    .single();

  return created ?? null;
}
