"use client";

import { Bar } from "@/components/ui/Bar";
import { formatHMS, msLeftToday, MS_PER_DAY } from "@/lib/engine/dates";
import { useNow } from "@/store/tick";

/**
 * Full at local midnight, empty a second before the next one. The number beside
 * it is the same thing in digits.
 */
export function TodayBar({
  serverNowMs,
  children,
}: {
  serverNowMs: number;
  /** The compact logged-time bar sits directly under the draining one. */
  children?: React.ReactNode;
}) {
  const nowMs = useNow(serverNowMs);
  const now = new Date(nowMs);

  const left = msLeftToday(now);
  const fraction = Math.max(0, Math.min(1, left / MS_PER_DAY));

  return (
    <section className="mb-10">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <span className="label">today</span>
        <span className="num text-sec text-text-2" suppressHydrationWarning>
          {formatHMS(left)} left today
        </span>
      </div>

      <Bar
        value={fraction}
        color="var(--text-3)"
        height={10}
        animate
        ariaLabel="Time left today"
      />

      {children}
    </section>
  );
}
