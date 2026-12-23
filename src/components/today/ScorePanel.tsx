"use client";

import { AnimatePresence, animate, motion, useMotionValue, useTransform } from "motion/react";
import { useEffect } from "react";

import { cn } from "@/lib/cn";
import { BLUE_AT, CHEST_AT, gradeOf } from "@/lib/engine/game";

/** A number that rolls to its new value instead of jumping. */
export function Rolling({ value, decimals = 0, className }: { value: number; decimals?: number; className?: string }) {
  const mv = useMotionValue(value);
  const text = useTransform(mv, (v) => v.toFixed(decimals));
  useEffect(() => {
    const controls = animate(mv, value, { duration: 0.6, ease: "easeOut" });
    return () => controls.stop();
  }, [mv, value]);
  return <motion.span className={className}>{text}</motion.span>;
}

function Flame({ lit }: { lit: boolean }) {
  return (
    <svg viewBox="0 0 16 20" className="h-4 w-3.5" aria-hidden="true">
      <path
        d="M8 1c1 3.2 5 5 5 9.6A5 5 0 0 1 3 10.8C3 8.4 4.3 7 5.4 5.7 5.6 7.6 6.5 8.6 7.6 8.9 7.1 6.4 7.4 3.6 8 1Z"
        fill={lit ? "var(--xp)" : "var(--text-3)"}
      />
    </svg>
  );
}

export function ScorePanel({
  completion,
  ratio,
  xpToday,
  rating,
  ratingDelta,
  tierName,
  tierColour,
  placementLeft,
  streak,
  ghost,
  level,
  levelInto,
  levelSpan,
}: {
  completion: number;
  /** The share of the list ticked, routines at half weight: red under half, blue from half, green when all. */
  ratio: number;
  xpToday: number;
  rating: number;
  ratingDelta: number;
  tierName: string;
  tierColour: string;
  placementLeft: number;
  streak: number;
  ghost: number | null;
  level: number;
  levelInto: number;
  levelSpan: number;
}) {
  const pct = completion * 100;
  const green = ratio >= 1;
  const blue = ratio >= BLUE_AT;
  // S is for every task ticked.
  const grade = green ? "S" : gradeOf(Math.min(completion, 0.998));
  const colour = green ? "var(--day-green)" : blue ? "var(--day-blue)" : "var(--day-red)";
  const ahead = ghost === null ? null : completion - ghost;

  return (
    <section className="mb-6 overflow-hidden rounded-box border border-border bg-surface" aria-label="Today's score">
      <div className="flex items-end justify-between gap-4 px-4 pt-4">
        <div>
          <p className="flex items-baseline gap-2">
            <Rolling value={pct} decimals={0} className="num text-[44px] leading-none text-text nav:text-[52px]" />
            <span className="num text-[20px] text-text-3">%</span>
          </p>
          <p className="mt-1 text-sec text-text-3">of today&apos;s work, by time</p>
        </div>
        <AnimatePresence mode="popLayout">
          <motion.span
            key={grade}
            initial={{ scale: 1.6, opacity: 0, rotate: -12 }}
            animate={{ scale: 1, opacity: 1, rotate: 0 }}
            exit={{ scale: 0.6, opacity: 0 }}
            transition={{ type: "spring", stiffness: 500, damping: 22 }}
            className={cn(
              "num grid size-14 place-items-center rounded-box border text-[28px]",
              green ? "border-day-green text-day-green" : blue ? "border-day-blue text-day-blue" : "border-day-red text-day-red",
            )}
            aria-label={`Grade ${grade}`}
          >
            {grade}
          </motion.span>
        </AnimatePresence>
      </div>

      {/* The bar: as long as the time done; red while under half the tasks are ticked, blue from half, green when all are. The chest waits at 85% of the time. */}
      <div className="relative mx-4 mt-4 h-3 overflow-hidden rounded-box bg-surface-2">
        <motion.div
          className="absolute inset-y-0 left-0"
          initial={false}
          animate={{ width: `${pct}%`, background: colour }}
          transition={{ type: "spring", stiffness: 120, damping: 20 }}
        />
        <span className="absolute inset-y-0 left-1/2 w-px bg-bg/80" aria-hidden="true" />
        <span className="absolute inset-y-0 w-px bg-xp/70" style={{ left: `${CHEST_AT * 100}%` }} aria-hidden="true" />
        {ghost !== null ? (
          <motion.span
            className="absolute -top-0.5 h-4 w-0.5 bg-text-2"
            initial={false}
            animate={{ left: `${Math.min(100, ghost * 100)}%` }}
            title="Your ghost: your recent average by this time"
            aria-hidden="true"
          />
        ) : null}
      </div>
      <div className="mx-4 mt-1.5 flex justify-between gap-2 text-[11px] text-text-3">
        <span className={green ? "text-day-green" : blue ? "text-day-blue" : "text-day-red"}>
          {green ? "green: all ticked" : blue ? "blue: half or more ticked" : "red: under half ticked"} · a routine counts half
        </span>
        <span className="text-xp/80">chest at 85% of the time</span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-px border-t border-border bg-border nav:grid-cols-4">
        <div className="bg-surface px-4 py-3">
          <p className="label">XP today</p>
          <p className="num mt-1 text-body text-xp">
            +<Rolling value={xpToday} />
          </p>
        </div>
        <div className="bg-surface px-4 py-3">
          <p className="label">Rating</p>
          <p className="num mt-1 text-body text-text">
            <Rolling value={rating + ratingDelta} />{" "}
            <span className={cn("text-sec", ratingDelta >= 0 ? "text-c-ok" : "text-c-danger")}>
              {ratingDelta >= 0 ? "+" : ""}
              {ratingDelta}
            </span>
          </p>
          <p className="text-[11px]" style={{ color: tierColour }}>
            {placementLeft > 0 ? `Placement: ${placementLeft} left` : tierName}
          </p>
        </div>
        <div className="bg-surface px-4 py-3">
          <p className="label">Streak</p>
          <p className="num mt-1 flex items-center gap-1.5 text-body text-text">
            <Flame lit={streak > 0} />
            {streak} {streak === 1 ? "day" : "days"}
          </p>
        </div>
        <div className="bg-surface px-4 py-3">
          <p className="label">Level {level}</p>
          <div className="mt-2 h-1.5 overflow-hidden rounded-box bg-surface-2">
            <motion.div
              className="h-full bg-xp"
              initial={false}
              animate={{ width: `${Math.min(100, (levelInto / Math.max(1, levelSpan)) * 100)}%` }}
              transition={{ type: "spring", stiffness: 120, damping: 20 }}
            />
          </div>
          <p className="num mt-1 text-[11px] text-text-3">
            {Math.max(0, levelSpan - levelInto)} XP to {level + 1}
          </p>
        </div>
      </div>

      {ahead !== null ? (
        <p className="border-t border-border px-4 py-2.5 text-[12px] text-text-3">
          Your ghost (your last week by this time):{" "}
          <span className="num text-text-2">{Math.round((ghost ?? 0) * 100)}%</span>.{" "}
          {ahead >= 0.02 ? <span className="text-c-ok">You are ahead of it.</span> : ahead <= -0.02 ? <span className="text-c-danger">It is ahead of you.</span> : "Neck and neck."}
        </p>
      ) : null}
    </section>
  );
}
