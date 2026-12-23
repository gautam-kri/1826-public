"use client";

import { motion } from "motion/react";

/**
 * The rating over time: one line, the tier boundaries behind it, the
 * peak marked, and today's provisional point hollow. Plain SVG.
 */
export function RatingChart({
  points,
  tiers,
  peak,
}: {
  points: Array<{ day: string; rating: number; provisional: boolean }>;
  tiers: Array<{ name: string; min: number; colour: string }>;
  peak: number;
}) {
  const W = 600;
  const H = 180;
  const PAD = { l: 8, r: 64, t: 12, b: 20 };
  if (points.length === 0) {
    return <p className="text-sec text-text-3">The line starts with your first full day.</p>;
  }
  const ratings = points.map((p) => p.rating);
  const lo = Math.min(...ratings, 1000) - 40;
  const hi = Math.max(...ratings, 1000) + 60;
  const x = (i: number) => PAD.l + (points.length === 1 ? (W - PAD.l - PAD.r) / 2 : (i / (points.length - 1)) * (W - PAD.l - PAD.r));
  const y = (r: number) => PAD.t + (1 - (r - lo) / (hi - lo)) * (H - PAD.t - PAD.b);
  const settled = points.filter((p) => !p.provisional);
  const path = settled.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.rating).toFixed(1)}`).join(" ");
  const last = points[points.length - 1];
  const peakIndex = settled.findIndex((p) => p.rating === peak);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Rating, now ${last.rating}`}>
      {tiers
        .filter((t) => t.min > lo && t.min < hi)
        .map((t) => (
          <g key={t.name}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t.min)} y2={y(t.min)} stroke={t.colour} strokeOpacity={0.35} strokeDasharray="3 5" />
            <text x={W - PAD.r + 6} y={y(t.min) + 4} fontSize="11" fill={t.colour} className="num">
              {t.name}
            </text>
          </g>
        ))}
      {settled.length > 1 ? (
        <motion.path d={path} fill="none" stroke="var(--text)" strokeWidth={2} strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.2, ease: "easeOut" }} />
      ) : null}
      {settled.length > 0 && last.provisional ? (
        <line
          x1={x(settled.length - 1)}
          y1={y(settled[settled.length - 1].rating)}
          x2={x(points.length - 1)}
          y2={y(last.rating)}
          stroke="var(--text-3)"
          strokeWidth={1.5}
          strokeDasharray="3 3"
        />
      ) : null}
      {peakIndex >= 0 && settled.length > 1 ? (
        <g>
          <rect x={x(peakIndex) - 3.5} y={y(peak) - 3.5} width={7} height={7} fill="var(--xp)" />
          <text x={x(peakIndex)} y={y(peak) - 8} fontSize="10" textAnchor="middle" fill="var(--xp)" className="num">
            peak {peak}
          </text>
        </g>
      ) : null}
      <rect
        x={x(points.length - 1) - 4}
        y={y(last.rating) - 4}
        width={8}
        height={8}
        fill={last.provisional ? "var(--bg)" : "var(--text)"}
        stroke="var(--text)"
        strokeWidth={1.5}
      />
      <text x={PAD.l} y={H - 4} fontSize="10" fill="var(--text-3)" className="num">
        {points[0].day.slice(8, 10)}/{points[0].day.slice(5, 7)}
      </text>
      <text x={W - PAD.r} y={H - 4} fontSize="10" textAnchor="end" fill="var(--text-3)" className="num">
        {last.provisional ? "today, so far" : `${last.day.slice(8, 10)}/${last.day.slice(5, 7)}`}
      </text>
    </svg>
  );
}
