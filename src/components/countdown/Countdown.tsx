"use client";

import { TOTAL_DAYS } from "@/lib/constants";
import { dayIndex, daysLeft, elapsedPercent } from "@/lib/engine/dates";
import { useNow } from "@/store/tick";

/**
 * The hero: days left, then the elapsed percentage creeping upward once a
 * second at five decimal places.
 */
export function Countdown({ serverNowMs }: { serverNowMs: number }) {
  const nowMs = useNow(serverNowMs);
  const now = new Date(nowMs);

  const left = daysLeft(now);
  const index = dayIndex(now);
  const elapsed = elapsedPercent(now, 5);

  return (
    <section className="mb-10">
      <div className="flex items-baseline gap-3">
        {/* The opening intro flies its number onto this one (data-countdown-hero). */}
        <span
          data-countdown-hero
          className="num text-[64px] leading-none text-text nav:text-[104px]"
          suppressHydrationWarning
        >
          {left}
        </span>
        <span className="num text-body text-text-3">of {TOTAL_DAYS}</span>
      </div>

      <p className="mt-3 text-body text-text-2" suppressHydrationWarning>
        {index >= 1 && index <= TOTAL_DAYS ? (
          <>
            day <span className="num">{index}</span>
          </>
        ) : index < 1 ? (
          <>
            starts in <span className="num">{1 - index}</span> days
          </>
        ) : (
          <>it is over</>
        )}
      </p>

      <div className="mt-6 flex items-baseline gap-3">
        <span className="label">elapsed</span>
        <span className="num text-[22px] text-text-2 nav:text-[28px]" suppressHydrationWarning>
          {elapsed}%
        </span>
      </div>
    </section>
  );
}
