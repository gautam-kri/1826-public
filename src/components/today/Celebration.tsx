"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect } from "react";

import { GAME_START_LABEL, WARM_UP_LABEL } from "@/lib/constants";

export type Moment =
  | { kind: "chest"; xp: number }
  | { kind: "clear"; xp: number }
  | { kind: "level"; level: number }
  | { kind: "blue" }
  /** The warm-up's list, all done. */
  | { kind: "preseason" };

/**
 * The big moments, one at a time over the page: the chest at 85%, the day
 * cleared, a level gained, the day turning blue. Gone after a couple of
 * seconds or a tap.
 */
export function Celebration({ moment, onDone }: { moment: Moment | null; onDone: () => void }) {
  useEffect(() => {
    if (!moment) return;
    const t = window.setTimeout(onDone, moment.kind === "clear" || moment.kind === "preseason" ? 3200 : 2200);
    return () => window.clearTimeout(t);
  }, [moment, onDone]);

  return (
    <AnimatePresence>
      {moment ? (
        <motion.button
          type="button"
          key={JSON.stringify(moment)}
          onClick={onDone}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[55] grid place-items-center bg-bg/80"
          aria-label="Dismiss"
        >
          <motion.div
            initial={{ scale: 0.4, rotate: -8, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            exit={{ scale: 1.3, opacity: 0 }}
            transition={{ type: "spring", stiffness: 360, damping: 18 }}
            className="flex flex-col items-center gap-3 px-6 text-center"
          >
            {moment.kind === "chest" ? (
              <>
                <Chest />
                <p className="num text-[26px] tracking-[0.2em] text-text">CHEST OPENED</p>
                <p className="num text-[40px] text-xp">+{moment.xp} XP</p>
                <p className="text-sec text-text-3">85% of the day. Push for the clear.</p>
              </>
            ) : moment.kind === "clear" ? (
              <>
                <motion.p
                  initial={{ scale: 3, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  transition={{ delay: 0.15, type: "spring", stiffness: 300, damping: 14 }}
                  className="num grid size-28 place-items-center rounded-box border-2 border-xp text-[72px] text-xp"
                >
                  S
                </motion.p>
                <p className="num text-[28px] tracking-[0.25em] text-text">DAY CLEARED</p>
                <p className="num text-body text-xp">+{moment.xp} XP full clear</p>
                <p className="text-sec text-text-3">Every box. Do it again tomorrow.</p>
              </>
            ) : moment.kind === "level" ? (
              <>
                <p className="label">Level up</p>
                <motion.p
                  initial={{ y: 30, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  className="num text-[96px] leading-none text-xp"
                >
                  {moment.level}
                </motion.p>
                <p className="text-sec text-text-3">The grind is working.</p>
              </>
            ) : moment.kind === "preseason" ? (
              <>
                <p className="num text-[26px] tracking-[0.2em] text-day-green">READY FOR {GAME_START_LABEL.toUpperCase()}</p>
                <p className="text-sec text-text-3">The whole list is done. {WARM_UP_LABEL} turn green.</p>
              </>
            ) : (
              <>
                <p className="num text-[26px] tracking-[0.2em] text-day-blue">BLUE DAY</p>
                <p className="text-sec text-text-3">Half the day&apos;s work done. The square turns blue.</p>
              </>
            )}
          </motion.div>
        </motion.button>
      ) : null}
    </AnimatePresence>
  );
}

function Chest() {
  return (
    <motion.svg viewBox="0 0 64 52" className="h-20 w-24" aria-hidden="true">
      <rect x="6" y="22" width="52" height="26" fill="none" stroke="var(--xp)" strokeWidth="3" />
      <motion.g initial={{ rotate: 0 }} animate={{ rotate: -28 }} transition={{ delay: 0.2, type: "spring", stiffness: 200, damping: 10 }} style={{ originX: "10%", originY: "100%" }}>
        <rect x="6" y="8" width="52" height="14" fill="none" stroke="var(--xp)" strokeWidth="3" />
      </motion.g>
      <rect x="28" y="26" width="8" height="8" fill="var(--xp)" />
      {[0, 1, 2, 3, 4].map((i) => (
        <motion.rect
          key={i}
          x={20 + i * 6}
          y="20"
          width="4"
          height="4"
          fill="var(--xp)"
          initial={{ y: 20, opacity: 0 }}
          animate={{ y: -6 - (i % 3) * 6, opacity: [0, 1, 0] }}
          transition={{ delay: 0.35 + i * 0.05, duration: 0.9 }}
        />
      ))}
    </motion.svg>
  );
}
