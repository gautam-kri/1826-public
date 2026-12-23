import Link from "next/link";
import { redirect } from "next/navigation";
import { after } from "next/server";

import { LOCALE } from "@/config/owner";
import { nowMs as clockMs } from "@/lib/clock";
import { Countdown } from "@/components/countdown/Countdown";
import { LifeGrid } from "@/components/countdown/LifeGrid";
import { Ticker } from "@/components/countdown/Ticker";
import { TodayBar } from "@/components/countdown/TodayBar";
import { TodayStrip } from "@/components/countdown/TodayStrip";
import { buttonClass } from "@/components/ui/Button";
import { GAME_START_LABEL, START_DATE, TOTAL_DAYS } from "@/lib/constants";
import { createAdminClient } from "@/lib/db/admin";
import { loadGame } from "@/lib/db/game";
import { loadLife } from "@/lib/db/life";
import { ensureQuote } from "@/lib/db/quote";
import { createClient } from "@/lib/db/server";
import { materializeDay } from "@/lib/db/today";
import { localDay } from "@/lib/engine/dates";
import { gridCodes, inPreseason } from "@/lib/engine/game";
import { CODE, FLOOR } from "@/lib/lines";

export const dynamic = "force-dynamic";

const ACTION = "w-full justify-center";

/**
 * Home: the countdown, today draining, how much of today's list is
 * done, the sentence to embody, the rank, and the 1826 squares in their three
 * colours.
 */
export default async function NowPage() {
  // One server timestamp seeds every ticking surface, so the first client
  // render matches the server exactly and hydration stays quiet.
  const serverNowMs = clockMs();
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const today = localDay(new Date(serverNowMs));
  await materializeDay(supabase, user.id, today);
  const life = await loadLife(supabase, user.id);
  const [game, tasksRes, notesRes, leaveRes] = await Promise.all([
    loadGame(supabase, user.id, today, life),
    supabase.from("day_tasks").select("minutes, done_at, skill, source").eq("user_id", user.id).eq("day", today).order("sort"),
    supabase.from("day_notes").select("quote").eq("user_id", user.id).eq("day", today).maybeSingle(),
    supabase.from("vacations").select("*").eq("user_id", user.id).lte("start_day", today).gte("end_day", today).limit(1).maybeSingle(),
  ]);

  const quote = notesRes.data?.quote ?? null;
  if (!quote) {
    // Written after the page is sent; it is there on the next visit.
    const userId = user.id;
    after(async () => {
      await ensureQuote(createAdminClient(), userId, today);
    });
  }

  // In the warm-up the strip counts its one list.
  const preseason = inPreseason(today) ? game.preseason : null;
  const tasks = (preseason ? preseason.rows : (tasksRes.data ?? [])).map((t) => ({ minutes: t.minutes, done: Boolean(t.done_at), skill: t.skill, source: t.source }));
  const results = new Map(game.history.days.map((d) => [d.day, d]));
  const { codes, percents } = gridCodes(START_DATE, TOTAL_DAYS, today, results, game.leaveDays, { preseasonDone: game.preseason?.done ?? false, marked: game.marked, sick: game.sickDays });
  const todayResult = results.get(today);

  return (
    <>
      <Ticker />

      <Countdown serverNowMs={serverNowMs} />

      {quote ? (
        <p className="-mt-4 mb-8 max-w-[60ch] border-l-2 border-xp/60 pl-3 text-body italic text-text-2">{quote}</p>
      ) : null}

      {/* The Code, and the floor under every day. */}
      <section className="mb-8 rounded-box border border-border bg-surface px-4 py-3" aria-label="The Code">
        <p className="label mb-2">The Code</p>
        <ol className="space-y-1.5">
          {CODE.map((rule, i) => (
            <li key={rule} className="flex gap-3 text-body text-text">
              <span className="num w-4 shrink-0 text-text-3">{i + 1}</span>
              <span>{rule}</span>
            </li>
          ))}
        </ol>
        <p className="mt-3 border-t border-border pt-2 text-sec text-text-2">
          <span className="label mr-2">The floor</span>
          {FLOOR}
        </p>
      </section>

      <TodayBar serverNowMs={serverNowMs}>
        <TodayStrip
          tasks={tasks}
          completion={todayResult?.completion ?? 0}
          xp={todayResult?.xp ?? 0}
          onLeave={leaveRes.data?.reason ?? null}
          sick={leaveRes.data?.kind === "sick"}
          preseason={preseason !== null}
        />
      </TodayBar>

      <Link
        href="/rank"
        className="mb-8 flex flex-wrap items-baseline gap-x-4 gap-y-1 rounded-box border border-border bg-surface px-4 py-3 hover:border-text-3"
      >
        {game.started ? null : (
          <span className="text-sec text-text-2">
            The game starts on {GAME_START_LABEL}: XP, the rating and streaks count from then.
          </span>
        )}
        <span className="num text-body" style={{ color: game.tier.colour }}>
          {game.history.placementLeft > 0 ? `Placement · ${game.history.placementLeft} left` : game.tier.name}
        </span>
        <span className="num text-sec text-text-2">
          rating {game.history.rating}
          {game.history.liveRating !== game.history.rating ? (
            <span className={game.history.liveRating > game.history.rating ? "text-c-ok" : "text-c-danger"}>
              {" "}
              {game.history.liveRating > game.history.rating ? "+" : "−"}
              {Math.abs(game.history.liveRating - game.history.rating)} so far
            </span>
          ) : null}
        </span>
        <span className="num text-sec text-text-2">level {game.level.level}</span>
        <span className="num text-sec text-text-2">
          {game.history.streak} {game.history.streak === 1 ? "day" : "days"} streak
        </span>
        <span className="num text-sec text-xp">{game.totalXp.toLocaleString(LOCALE)} XP</span>
      </Link>

      <LifeGrid serverNowMs={serverNowMs} codes={codes} percents={percents} />

      {/* Four equal buttons spanning the width: two by two on a phone, one row on a wide screen. */}
      <section className="grid grid-cols-2 gap-3 nav:grid-cols-4">
        <Link href="/today" className={buttonClass("primary", "lg", ACTION)}>
          Open today
        </Link>
        <Link href="/goals" className={buttonClass("ghost", "lg", ACTION)}>
          Goals
        </Link>
        <Link href="/fun" className={buttonClass("ghost", "lg", ACTION)}>
          Fun
        </Link>
        <Link href="/rank" className={buttonClass("ghost", "lg", ACTION)}>
          Rank
        </Link>
      </section>
    </>
  );
}
