"use server";

import { revalidatePath } from "next/cache";

import { z } from "zod";

import { nowIso } from "@/lib/clock";
import { loadGame } from "@/lib/db/game";
import { loadLife } from "@/lib/db/life";
import { createClient } from "@/lib/db/server";
import { localDay } from "@/lib/engine/dates";
import { DESK_RANKS, LIFE_REWARD_LEVELS } from "@/lib/engine/game";

/**
 * Rewards he promises himself: one for each Desk level, as
 * the Desk plan asks, and one for some life levels. Claimed once reached.
 */

export interface RewardResult {
  error?: string;
}

const trackSchema = z.enum(["desk", "life"]);

function validLevel(track: "desk" | "life", level: number): boolean {
  return track === "desk" ? DESK_RANKS.some((r) => r.level === level) : (LIFE_REWARD_LEVELS as readonly number[]).includes(level);
}

export async function saveReward(track: "desk" | "life", level: number, reward: string): Promise<RewardResult> {
  if (!trackSchema.safeParse(track).success || !validLevel(track, level)) return { error: "Unknown level." };
  const text = reward.trim().slice(0, 200);
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not signed in." };

  const { data: existing } = await supabase.from("game_rewards").select("claimed_at").eq("user_id", user.id).eq("track", track).eq("level", level).maybeSingle();
  if (existing?.claimed_at) return { error: "That one is claimed already." };
  if (!text) {
    await supabase.from("game_rewards").delete().eq("user_id", user.id).eq("track", track).eq("level", level);
  } else {
    const { error } = await supabase.from("game_rewards").upsert({ user_id: user.id, track, level, reward: text }, { onConflict: "user_id,track,level" });
    if (error) return { error: "Could not save it." };
  }
  revalidatePath("/rank");
  return {};
}

/** Claimed: only once the level is really reached, worked out here from the checklist. */
export async function claimReward(track: "desk" | "life", level: number): Promise<RewardResult> {
  if (!trackSchema.safeParse(track).success || !validLevel(track, level)) return { error: "Unknown level." };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not signed in." };

  const life = await loadLife(supabase, user.id);
  const game = await loadGame(supabase, user.id, localDay(), life);
  const reached = track === "desk" ? game.desk.level >= level : game.level.level >= level;
  if (!reached) return { error: "Not there yet." };

  const { data, error } = await supabase
    .from("game_rewards")
    .update({ claimed_at: nowIso() })
    .eq("user_id", user.id)
    .eq("track", track)
    .eq("level", level)
    .is("claimed_at", null)
    .select("id");
  if (error) return { error: "Could not claim it." };
  if (!data || data.length === 0) return { error: "Write the reward first." };
  revalidatePath("/rank");
  return {};
}
