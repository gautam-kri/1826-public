import { cn } from "@/lib/cn";

export interface BarSegment {
  /** 0..1 */
  from: number;
  /** 0..1 */
  to: number;
  color: string;
  opacity?: number;
}

export interface BarProps {
  /** Single fill from the left edge, 0..1. Ignored when `segments` is given. */
  value?: number;
  /** Arbitrary coloured spans, for stacked and ratchet bars. */
  segments?: BarSegment[];
  /** Positions (0..1) drawn as 1px marks across the bar. */
  ticks?: number[];
  /** A 1px lighter line the fill cannot cross — the wall. */
  cap?: number;
  /** Fill colour when using `value`. */
  color?: string;
  height?: number;
  /** Ease the fill width; used by the draining today-bar. */
  animate?: boolean;
  className?: string;
  ariaLabel?: string;
}

const pct = (n: number) => `${(clamp01(n) * 100).toFixed(4)}%`;

function clamp01(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.min(1, Math.max(0, n));
}

export function Bar({
  value,
  segments,
  ticks,
  cap,
  color = "var(--text-2)",
  height = 8,
  animate = false,
  className,
  ariaLabel,
}: BarProps) {
  const spans: BarSegment[] = segments ?? (value === undefined ? [] : [{ from: 0, to: value, color }]);

  return (
    <div
      className={cn("relative w-full overflow-hidden rounded-box border border-border bg-surface-2", className)}
      style={{ height }}
      role="img"
      aria-label={ariaLabel}
    >
      {spans.map((s, i) => (
        <div
          key={i}
          className="absolute inset-y-0"
          style={{
            left: pct(s.from),
            width: pct(Math.max(0, s.to - s.from)),
            background: s.color,
            opacity: s.opacity,
            transition: animate ? "width 1s linear, left 1s linear" : undefined,
          }}
        />
      ))}

      {ticks?.map((t, i) => (
        <div
          key={`tick-${i}`}
          className="absolute inset-y-0 w-px"
          style={{ left: pct(t), background: "var(--bg)" }}
        />
      ))}

      {cap !== undefined && (
        <div
          className="absolute inset-y-0 w-px"
          style={{ left: pct(cap), background: "var(--text-3)" }}
        />
      )}
    </div>
  );
}
