import { redirect } from "next/navigation";

import { RankView, type RankData } from "@/components/rank/RankView";
import { loadGame } from "@/lib/db/game";
import { ensureSeeded, loadLife } from "@/lib/db/life";
import { createClient } from "@/lib/db/server";
import { START_DATE } from "@/lib/constants";
import { addDays, localDay } from "@/lib/engine/dates";
import { ACHIEVEMENTS, beforeGameColour, BLUE_AT, CHEST_AT, DESK_RANKS, expectedScore, GAME_START, levelTitle, LIFE_REWARD_LEVELS, ratingDelta, TIERS } from "@/lib/engine/game";
import { skillColour } from "@/lib/life/skills";

export const dynamic = "force-dynamic";

/** The Rank tab: levelling up on Earth. */
export default async function RankPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  await ensureSeeded(supabase, user.id);
  const today = localDay();
  const life = await loadLife(supabase, user.id);
  const [game, { data: rewardRows }] = await Promise.all([
    loadGame(supabase, user.id, today, life),
    supabase.from("game_rewards").select("track, level, reward, claimed_at").eq("user_id", user.id),
  ]);

  const h = game.history;
  // Days before the game: red, as on the grid, the pre-season blue or green, leave pink.
  const firstPlayed = h.days[0]?.day ?? (today < GAME_START ? today : GAME_START);
  const before: string[] = [];
  for (let d = START_DATE; d < firstPlayed && d < today; d = addDays(d, 1)) before.push(d);
  const todayResult = h.days.find((d) => d.day === today && d.colour === "today") ?? null;
  const placement = h.placementLeft > 0;
  const earnedKeys = new Set(game.earned.map((a) => a.key));
  const past = h.days.filter((d) => d.colour === "green" || d.colour === "blue" || d.colour === "red");

  // Near misses: days a few points short of a chest or of blue, the kind that sting.
  const nearMisses = past
    .filter((d) => (d.completion < CHEST_AT && d.completion >= CHEST_AT - 0.08) || (d.ratio < BLUE_AT && d.ratio >= BLUE_AT - 0.1))
    .slice(-3)
    .map((d) => (d.ratio < BLUE_AT && d.ratio >= BLUE_AT - 0.1 ? { day: d.day, have: d.ratio, missed: "blue" as const } : { day: d.day, have: d.completion, missed: "chest" as const }));

  const data: RankData = {
    today,
    startsOn: game.started ? null : GAME_START,
    level: game.level,
    title: levelTitle(game.level.level),
    totalXp: game.totalXp,
    rating: h.rating,
    liveRating: h.liveRating,
    peakRating: h.peakRating,
    tier: { name: game.tier.name, colour: game.tier.colour, next: game.tier.next ? { name: game.tier.next.name, min: game.tier.next.min } : null },
    liveTier: { name: game.liveTier.name, colour: game.liveTier.colour },
    tiers: TIERS.filter((t) => Number.isFinite(t.min)).map((t) => ({ name: t.name, min: t.min, colour: t.colour })),
    placementLeft: h.placementLeft,
    streak: h.streak,
    longestStreak: h.longestStreak,
    stakes: { completion: todayResult?.completion ?? null, win: ratingDelta(h.rating, 1, placement), loss: ratingDelta(h.rating, 0, placement), par: Math.round(100 * expectedScore(h.rating)) },
    days: [
      ...before.map((day) => ({ day, grade: "", colour: beforeGameColour(day, game.leaveDays, game.preseason?.done ?? false, game.marked, game.sickDays), completion: 0, xp: 0, rating: h.rating, chest: false })),
      ...h.days.map((d) => ({ day: d.day, grade: d.grade, colour: d.colour, completion: d.completion, xp: d.xp, rating: d.ratingAfter, chest: d.bonus.chest > 0 })),
    ],
    skills: game.skills.map((s) => ({ key: s.key, name: s.name, from: s.from, xp: s.xp, level: s.level, into: s.into, span: s.span, colour: skillColour(s.key) })),
    desk: { xp: game.deskXp, level: game.desk.level, name: game.desk.name, next: game.desk.next ? { level: game.desk.next.level, name: game.desk.next.name, xp: game.desk.next.xp } : null },
    deskRanks: DESK_RANKS.map((r) => ({ level: r.level, name: r.name, xp: r.xp })),
    lifeLevels: [...LIFE_REWARD_LEVELS],
    rewards: (rewardRows ?? []).map((r) => ({ track: r.track, level: r.level, reward: r.reward, claimed: Boolean(r.claimed_at) })),
    achievements: ACHIEVEMENTS.map((a) => ({ key: a.key, title: a.title, description: a.description, xp: a.xp, desk: Boolean(a.desk), hidden: Boolean(a.hidden), earned: earnedKeys.has(a.key) })),
    records: {
      sDays: h.sDays,
      blueDays: h.blueDays,
      redDays: h.redDays,
      bestDayXp: h.bestDayXp,
      chests: h.days.filter((d) => d.bonus.chest > 0).length,
      achievementXp: game.achievementXp,
    },
    nearMisses,
    stopLoss: h.stopLoss,
  };

  return <RankView data={data} />;
}
