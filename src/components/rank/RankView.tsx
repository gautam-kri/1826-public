"use client";

import { animate, motion, useMotionValue, useTransform } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { LOCALE } from "@/config/owner";
import { formatDay } from "@/lib/engine/dates";
import { GAME_START_LABEL, WARM_UP_LABEL } from "@/lib/constants";
import { claimReward, saveReward } from "@/app/rank/actions";
import { GradeCalendar, type CalendarDay } from "@/components/rank/GradeCalendar";
import { RatingChart } from "@/components/rank/RatingChart";
import { Burst, type BurstHandle } from "@/components/today/Burst";
import { sfx } from "@/components/today/sfx";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/cn";

export interface RankData {
  today: string;
  /** The game's first day while it has not started , else null. */
  startsOn: string | null;
  level: { level: number; into: number; span: number };
  title: { title: string; next: { from: number; title: string } | null };
  totalXp: number;
  rating: number;
  liveRating: number;
  peakRating: number;
  tier: { name: string; colour: string; next: { name: string; min: number } | null };
  liveTier: { name: string; colour: string };
  tiers: Array<{ name: string; min: number; colour: string }>;
  placementLeft: number;
  streak: number;
  longestStreak: number;
  stakes: { completion: number | null; win: number; loss: number; par: number };
  days: Array<CalendarDay & { xp: number; rating: number }>;
  skills: Array<{ key: string; name: string; from: string; xp: number; level: number; into: number; span: number; colour: string }>;
  desk: { xp: number; level: number; name: string; next: { level: number; name: string; xp: number } | null };
  deskRanks: Array<{ level: number; name: string; xp: number }>;
  lifeLevels: number[];
  rewards: Array<{ track: "desk" | "life"; level: number; reward: string; claimed: boolean }>;
  achievements: Array<{ key: string; title: string; description: string; xp: number; desk: boolean; hidden: boolean; earned: boolean }>;
  records: { sDays: number; blueDays: number; redDays: number; bestDayXp: number; chests: number; achievementXp: number };
  /** Days a little short: of a blue day (by tasks ticked) or of a chest (by time). */
  nearMisses: Array<{ day: string; have: number; missed: "blue" | "chest" }>;
  stopLoss: boolean;
}

/** A number that counts up from zero when the page arrives. */
function CountUp({ value, className }: { value: number; className?: string }) {
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => Math.round(v).toLocaleString(LOCALE));
  useEffect(() => {
    const c = animate(mv, value, { duration: 1.1, ease: [0.22, 1, 0.36, 1] });
    return () => c.stop();
  }, [mv, value]);
  return <motion.span className={className}>{text}</motion.span>;
}

function Bar({ value, colour, height = 8, delay = 0 }: { value: number; colour: string; height?: number; delay?: number }) {
  return (
    <div className="relative overflow-hidden rounded-box bg-surface-2" style={{ height }}>
      <motion.div
        className="absolute inset-y-0 left-0"
        style={{ background: colour }}
        initial={{ width: 0 }}
        animate={{ width: `${Math.max(value > 0 ? 1 : 0, Math.min(100, value * 100))}%` }}
        transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1], delay }}
      />
    </div>
  );
}

function Section({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <motion.section initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-40px" }} transition={{ duration: 0.4 }} className={cn("mb-12", className)}>
      <p className="label mb-3">{label}</p>
      {children}
    </motion.section>
  );
}

const shortDay = (d: string) => formatDay(d, { weekday: "short", day: "numeric", month: "short" });

function signed(n: number): string {
  return n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "±0";
}

/** The player card: level and title, XP, the rating and its tier, the streak. */
function PlayerCard({ data }: { data: RankData }) {
  const xpLeft = data.level.span - data.level.into;
  const toTier = data.tier.next ? data.tier.next.min - data.rating : null;
  const delta = data.liveRating - data.rating;
  const recent = data.days.slice(-7);
  return (
    <motion.div initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} className="relative mb-8 overflow-hidden rounded-box border border-border bg-surface p-6">
      <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[3px]" style={{ background: data.tier.colour }} />
      <div className="grid grid-cols-1 gap-8 nav:grid-cols-[1fr_auto]">
        <div className="flex items-start gap-5">
          <motion.div
            initial={{ rotate: -90, scale: 0.6, opacity: 0 }}
            animate={{ rotate: 0, scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 220, damping: 16 }}
            className="grid h-24 w-24 shrink-0 place-items-center border-2 border-xp"
          >
            <span className="num text-[44px] leading-none text-xp">{data.level.level}</span>
          </motion.div>
          <div className="min-w-0 flex-1">
            <p className="label">level {data.level.level}</p>
            <p className="mt-1 text-[24px] leading-tight text-text nav:text-[28px]">{data.title.title}</p>
            <div className="mt-4">
              <Bar value={data.level.into / Math.max(1, data.level.span)} colour="var(--xp)" height={10} />
              <p className="num mt-1.5 text-[12px] text-text-3">
                {data.level.into} / {data.level.span} XP · <span className="text-xp">{xpLeft} to level {data.level.level + 1}</span>
              </p>
              {data.title.next ? (
                <p className="mt-1 text-[12px] text-text-3">
                  {data.title.next.title} at level {data.title.next.from}.
                </p>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-1 nav:items-end nav:text-right">
          <p className="label">rating</p>
          <CountUp value={data.rating} className="num text-[48px] leading-none text-text" />
          {delta !== 0 ? (
            <span className={cn("num text-[12px]", delta > 0 ? "text-c-ok" : "text-c-danger")}>
              {signed(delta)} if today ended now{data.liveTier.name !== data.tier.name ? `: ${data.liveTier.name}` : ""}
            </span>
          ) : null}
          <span className="num mt-1 inline-block self-start border px-2 py-0.5 text-[13px] tracking-[0.12em] nav:self-end" style={{ borderColor: data.tier.colour, color: data.tier.colour }}>
            {data.tier.name.toUpperCase()}
          </span>
          <p className="num mt-1 text-[12px] text-text-3">
            peak {data.peakRating}
            {toTier !== null && data.tier.next ? ` · ${toTier} to ${data.tier.next.name}` : ""}
          </p>
          {data.placementLeft > 0 ? (
            <p className="mt-1 text-[12px] text-c-warn">
              Placement: {data.placementLeft} {data.placementLeft === 1 ? "day" : "days"} left. Each counts 1.6 times.
            </p>
          ) : null}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-border pt-5">
        <div className="flex items-center gap-3">
          <span className="num text-[28px] leading-none text-text">{data.streak}</span>
          <span className="text-sec text-text-2">
            blue {data.streak === 1 ? "day" : "days"} in a row
            <span className="block text-[12px] text-text-3">longest {data.longestStreak}</span>
          </span>
        </div>
        <div className="flex gap-1" aria-label="The last seven days">
          {recent.map((d) => (
            <span
              key={d.day}
              title={`${d.day}: ${d.colour}`}
              className={cn("h-4 w-4", d.colour === "today" && "border border-c-ok")}
              style={{
                background:
                  d.colour === "green"
                    ? "var(--day-green)"
                    : d.colour === "blue"
                      ? "var(--day-blue)"
                      : d.colour === "red"
                        ? "var(--day-red)"
                        : d.colour === "leave"
                          ? "var(--day-pink)"
                          : d.colour === "sick"
                            ? "var(--day-sick)"
                            : "transparent",
              }}
            />
          ))}
        </div>
        <span className="num ml-auto text-sec text-text-2">
          <CountUp value={data.totalXp} className="text-xp" /> XP all told
        </span>
      </div>
    </motion.div>
  );
}

/** What today is worth: the win and the loss, side by side. */
function Stakes({ data }: { data: RankData }) {
  const at = data.stakes.completion;
  return (
    <div className="mb-12 grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div className="rounded-box border border-border bg-surface px-5 py-4">
        <p className="label mb-1">finish today</p>
        <p className="num text-[30px] leading-none text-c-ok">{signed(data.stakes.win)}</p>
        <p className="mt-2 text-[13px] text-text-3">
          Par at your rating is {data.stakes.par}% of the list.{at !== null ? ` You are at ${Math.round(at * 100)}%.` : ""}
        </p>
      </div>
      <div className="rounded-box border border-border bg-surface px-5 py-4">
        <p className="label mb-1">leave it red</p>
        <p className="num text-[30px] leading-none text-c-danger">{signed(data.stakes.loss)}</p>
        <p className="mt-2 text-[13px] text-text-3">
          {data.streak > 0 ? `And the ${data.streak}-day streak ends at midnight.` : "A blue day today starts a streak."}
          {data.stopLoss ? " Two red days already: today is a minimum day." : ""}
        </p>
      </div>
    </div>
  );
}

function RewardRow({
  track,
  level,
  name,
  sub,
  reached,
  current,
  reward,
  onClaimed,
}: {
  track: "desk" | "life";
  level: number;
  name: string;
  sub: string;
  reached: boolean;
  current: boolean;
  reward: { reward: string; claimed: boolean } | undefined;
  onClaimed: (el: HTMLElement) => void;
}) {
  const [text, setText] = useState(reward?.reward ?? "");
  const [pending, start] = useTransition();
  const { toast } = useToast();
  const router = useRouter();
  const saved = reward?.reward ?? "";
  const claimed = Boolean(reward?.claimed);

  function save() {
    if (text.trim() === saved) return;
    start(async () => {
      const result = await saveReward(track, level, text);
      if (result.error) toast(result.error, "danger");
      else router.refresh();
    });
  }

  return (
    <li className={cn("grid grid-cols-[auto_1fr] items-start gap-4 border-l-2 py-3 pl-4", reached ? "border-xp" : current ? "border-text-2" : "border-border")}>
      <span className={cn("num grid h-9 w-9 place-items-center border text-sec", reached ? "border-xp text-xp" : "border-border text-text-3")}>{level}</span>
      <div className="min-w-0">
        <p className={cn("text-body", reached ? "text-text" : "text-text-2")}>
          {name}
          <span className="num ml-2 text-[12px] text-text-3">{sub}</span>
        </p>
        {claimed ? (
          <p className="mt-1 text-sec text-xp">Claimed: {saved}</p>
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onBlur={save}
              onKeyDown={(e) => {
                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              }}
              maxLength={200}
              placeholder={reached ? "Write it, then claim it" : "The reward you promise yourself"}
              className="h-9 min-w-0 flex-1 rounded-box border border-border bg-bg px-3 text-sec text-text placeholder:text-text-3"
              aria-label={`Reward for ${name}`}
            />
            {reached && saved ? (
              <motion.button
                type="button"
                disabled={pending}
                whileTap={{ scale: 0.94 }}
                animate={{ boxShadow: ["0 0 0 0 rgba(224,194,122,0)", "0 0 0 6px rgba(224,194,122,0.18)", "0 0 0 0 rgba(224,194,122,0)"] }}
                transition={{ duration: 1.8, repeat: Infinity }}
                onClick={(e) => {
                  const el = e.currentTarget;
                  start(async () => {
                    const result = await claimReward(track, level);
                    if (result.error) toast(result.error, "danger");
                    else {
                      onClaimed(el);
                      router.refresh();
                    }
                  });
                }}
                className="num h-9 border border-xp px-3 text-sec text-xp"
              >
                CLAIM
              </motion.button>
            ) : null}
          </div>
        )}
      </div>
    </li>
  );
}

/** The Rank tab. */
export function RankView({ data }: { data: RankData }) {
  const burst = useRef<BurstHandle>(null);
  const rewardOf = (track: "desk" | "life", level: number) => data.rewards.find((r) => r.track === track && r.level === level);
  const celebrate = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    burst.current?.burst(r.left + r.width / 2, r.top + r.height / 2, { colours: ["#E0C27A", "#F6D58E", "#C9A25E", "#6FA88F"], count: 80, power: 1.3 });
    burst.current?.rain(["#E0C27A", "#C9A25E"], 1.4);
    sfx.level();
  };

  const points = data.days
    // Days with a checklist only: before it, there was no rating to move.
    .filter((d) => d.grade !== "" && (d.colour === "green" || d.colour === "blue" || d.colour === "red" || d.colour === "today"))
    .map((d) => ({ day: d.day, rating: d.rating, provisional: d.colour === "today" }));
  const life = data.achievements.filter((a) => !a.desk);
  const desk = data.achievements.filter((a) => a.desk);
  const earnedCount = data.achievements.filter((a) => a.earned).length;
  const deskNext = data.desk.next;
  const deskFloor = data.deskRanks.find((r) => r.level === data.desk.level)?.xp ?? 0;

  return (
    <div>
      <Burst ref={burst} />
      <header className="mb-6 flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-[20px] leading-tight text-text nav:text-[24px]">Rank</h1>
        <span className="text-sec text-text-3">Levelling up on Earth</span>
      </header>

      {data.startsOn ? (
        <p className="mb-6 rounded-box border border-day-blue/50 bg-surface px-4 py-3 text-sec leading-relaxed text-text-2">
          The game starts on {GAME_START_LABEL}. XP, the rating, streaks and achievements count from then; until then, finish the warm-up&rsquo;s
          list on Today. {WARM_UP_LABEL} are blue days, green once that list is done.
        </p>
      ) : null}
      <PlayerCard data={data} />
      {data.startsOn ? null : <Stakes data={data} />}

      <Section label="rating">
        <div className="rounded-box border border-border bg-surface p-4">
          <RatingChart points={points} tiers={data.tiers} peak={data.peakRating} />
        </div>
        <p className="mt-2 text-[12px] text-text-3">
          Like a chess rating: a day above par lifts it, below par drops it. Par climbs with you, from half the list at 1000 to 95% at 1900.
        </p>
      </Section>

      <Section label="the grades">
        <GradeCalendar days={data.days} today={data.today} />
        {data.nearMisses.length > 0 ? (
          <ul className="mt-4 flex flex-col gap-1">
            {data.nearMisses.map((m) => (
              <li key={m.day} className="text-[13px] text-c-warn">
                {shortDay(m.day)}: {Math.round(m.have * 100)}% of the {m.missed === "blue" ? "tasks" : "time"}, {Math.round(((m.missed === "blue" ? 0.5 : 0.85) - m.have) * 100)} points short of {m.missed === "blue" ? "a blue day" : "a chest"}.
              </li>
            ))}
          </ul>
        ) : null}
      </Section>

      <Section label="skills">
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 nav:grid-cols-3">
          {data.skills.map((s, i) => (
            <motion.li key={s.key} initial={{ opacity: 0, y: 10 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true }} transition={{ delay: i * 0.05 }} className="rounded-box border border-border bg-surface px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-body text-text">{s.name}</span>
                <span className="num text-[22px] leading-none" style={{ color: s.colour }}>
                  {s.level}
                </span>
              </div>
              <p className="mt-0.5 text-[12px] text-text-3">{s.from}</p>
              <div className="mt-3">
                <Bar value={s.into / s.span} colour={s.colour} height={6} delay={0.1 + i * 0.05} />
              </div>
              <p className="num mt-1 text-[11px] text-text-3">
                {s.xp.toLocaleString(LOCALE)} XP · {s.span - s.into} to {s.level + 1}
              </p>
            </motion.li>
          ))}
        </ul>
      </Section>

      <Section label="desk">
        <div className="mb-4 rounded-box border border-border bg-surface px-5 py-4">
          <p className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-[22px] text-text">{data.desk.name}</span>
            <span className="num text-sec text-text-2">{data.desk.xp.toLocaleString(LOCALE)} Desk XP</span>
          </p>
          {deskNext ? (
            <>
              <div className="mt-3">
                <Bar value={(data.desk.xp - deskFloor) / Math.max(1, deskNext.xp - deskFloor)} colour="var(--sk-desk)" height={8} />
              </div>
              <p className="num mt-1.5 text-[12px] text-text-3">
                {deskNext.xp - data.desk.xp} to {deskNext.name}
              </p>
            </>
          ) : (
            <p className="mt-2 text-sec text-xp">{data.desk.name}. The top of the desk.</p>
          )}
        </div>
        <p className="mb-2 text-[13px] text-text-3">A reward for each rank, written before you start, as the plan says. Claim each when you get there.</p>
        <ul>
          {data.deskRanks.map((r) => (
            <RewardRow
              key={r.level}
              track="desk"
              level={r.level}
              name={r.name}
              sub={`${r.xp.toLocaleString(LOCALE)} XP`}
              reached={data.desk.level >= r.level}
              current={data.desk.level + 1 === r.level}
              reward={rewardOf("desk", r.level)}
              onClaimed={celebrate}
            />
          ))}
        </ul>
      </Section>

      <Section label="life levels">
        <p className="mb-2 text-[13px] text-text-3">The big ones, from level 30.</p>
        <ul>
          {data.lifeLevels.map((lv) => (
            <RewardRow
              key={lv}
              track="life"
              level={lv}
              name={`Level ${lv}`}
              sub=""
              reached={data.level.level >= lv}
              current={data.level.level < lv && (data.lifeLevels.find((x) => x > data.level.level) ?? -1) === lv}
              reward={rewardOf("life", lv)}
              onClaimed={celebrate}
            />
          ))}
        </ul>
      </Section>

      <Section label={`achievements · ${earnedCount} of ${data.achievements.length}`}>
        {[
          { title: "Life", list: life },
          { title: "Desk", list: desk },
        ].map((group) => (
          <div key={group.title} className="mb-6">
            <p className="mb-2 text-sec text-text-2">{group.title}</p>
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {[...group.list.filter((a) => a.earned), ...group.list.filter((a) => !a.earned)].map((a) => (
                <li
                  key={a.key}
                  className={cn("rounded-box border px-4 py-3", a.earned ? "border-xp bg-[color-mix(in_srgb,var(--xp)_7%,var(--surface))]" : "border-border bg-surface")}
                >
                  <p className="flex items-baseline justify-between gap-3">
                    <span className={cn("text-sec", a.earned ? "text-text" : "text-text-3")}>{a.hidden && !a.earned ? "???" : a.title}</span>
                    <span className={cn("num shrink-0 text-[12px]", a.earned ? "text-xp" : "text-text-3")}>+{a.xp}</span>
                  </p>
                  <p className="mt-0.5 text-[12px] text-text-3">{a.hidden && !a.earned ? "Hidden until you earn it." : a.description}</p>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </Section>

      <Section label="records">
        <dl className="grid max-w-[520px] grid-cols-2 gap-x-8 gap-y-2 text-sec">
          {[
            ["Flawless days", data.records.sDays],
            ["Blue days", data.records.blueDays],
            ["Red days", data.records.redDays],
            ["Chests opened", data.records.chests],
            ["Best day", `${data.records.bestDayXp} XP`],
            ["From achievements", `${data.records.achievementXp} XP`],
            ["Longest streak", data.longestStreak],
            ["Peak rating", data.peakRating],
          ].map(([k, v]) => (
            <div key={String(k)} className="flex justify-between gap-4 border-b border-border py-1">
              <dt className="text-text-3">{k}</dt>
              <dd className="num text-text">{v}</dd>
            </div>
          ))}
        </dl>
      </Section>
    </div>
  );
}
