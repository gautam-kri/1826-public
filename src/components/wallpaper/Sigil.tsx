"use client";

import { useMemo } from "react";

import { TOTAL_DAYS, YEAR_LENGTHS } from "@/lib/constants";
import { dayIndex, daysLeft, elapsedPercent } from "@/lib/engine/dates";
import { LOCK_LINE } from "@/lib/lines";

/**
 * The sigil: 1826 drawn as five rings, one for each year of the
 * plan, each tick a day — green when the whole list got done,
 * blue from half, red below, pink on leave, today bright, the rest still dark.
 * Days left in the middle, and his line underneath. The
 * opening intro fills it in (components/intro).
 */

/** Server and browser disagree in the last digit of cos and sin: round, so the page hydrates. */
const r2 = (v: number) => Math.round(v * 100) / 100;

export const SIGIL_COLOURS: Record<string, string> = {
  g: "#5FB47F",
  b: "#5B85C4",
  r: "#8E4A4A",
  p: "#C47FB0",
  t: "#F2F2F2",
  f: "#25292F",
  q: "#3A2735",
  m: "#CFB759",
  n: "#3A3420",
};

export function Sigil({ nowMs, codes }: { nowMs: number; codes: string | null }) {
  const now = new Date(nowMs);
  const today = dayIndex(now);
  const left = daysLeft(now);

  // Without the day's codes (no key), past days are red and today is today.
  const codeOf = (day: number): string => {
    if (codes && codes.length >= day) return codes[day - 1];
    return day < today ? "r" : day === today ? "t" : "f";
  };

  const ticks = useMemo(() => {
    const out: Array<{ day: number; x1: number; y1: number; x2: number; y2: number; width: number }> = [];
    let first = 1;
    YEAR_LENGTHS.forEach((len, ring) => {
      const r = 230 + ring * 46;
      const width = ((2 * Math.PI * r) / len) * 0.62;
      for (let i = 0; i < len; i++) {
        const a = -Math.PI / 2 + (2 * Math.PI * (i + 0.5)) / len;
        out.push({
          day: first + i,
          x1: r2(500 + Math.cos(a) * (r - 15)),
          y1: r2(500 + Math.sin(a) * (r - 15)),
          x2: r2(500 + Math.cos(a) * (r + 15)),
          y2: r2(500 + Math.sin(a) * (r + 15)),
          width: r2(width),
        });
      }
      first += len;
    });
    return out;
  }, []);

  const vertices = Array.from({ length: 5 }, (_, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / 5;
    return [r2(500 + Math.cos(a) * 480), r2(500 + Math.sin(a) * 480)] as const;
  });
  const pentagon = vertices.map(([x, y]) => `${x},${y}`).join(" ");
  // The same five points taken two at a time: the star behind the years.
  const star = [0, 2, 4, 1, 3].map((i) => `${vertices[i][0]},${vertices[i][1]}`).join(" ");

  return (
    <svg viewBox="0 0 1000 1180" className="h-full w-full" role="img" aria-label={`${left} days left of ${TOTAL_DAYS}`}>
      <defs>
        <radialGradient id="sigil-glow">
          <stop offset="0%" stopColor="#F2F2F2" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#F2F2F2" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* The slow halo: a pentagon for the five years, turning once in ten minutes. */}
      <g className="sigil-turn" style={{ transformOrigin: "500px 500px" }}>
        <circle cx={500} cy={500} r={480} fill="none" stroke="#2A2D32" strokeWidth={1} />
        {Array.from({ length: 60 }, (_, i) => {
          const a = (2 * Math.PI * i) / 60;
          const x = r2(500 + Math.cos(a) * 480);
          const y = r2(500 + Math.sin(a) * 480);
          return <rect key={i} x={x - 2} y={y - 2} width={4} height={4} fill="#2A2D32" transform={`rotate(${(i * 6) % 90} ${x} ${y})`} />;
        })}
        <polygon points={pentagon} fill="none" stroke="#24272C" strokeWidth={1.2} />
        <polygon points={star} fill="none" stroke="#3A1F22" strokeWidth={1.2} opacity={0.8} />
        {Array.from({ length: 5 }, (_, i) => {
          const [x, y] = vertices[i];
          return <rect key={i} x={x - 6} y={y - 6} width={12} height={12} fill="#0E0F11" stroke="#8E4A4A" strokeWidth={1.5} transform={`rotate(45 ${x} ${y})`} />;
        })}
      </g>

      {ticks.map((t) => {
        const code = codeOf(t.day);
        return <line key={t.day} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke={SIGIL_COLOURS[code] ?? SIGIL_COLOURS.f} strokeWidth={t.width} className={code === "t" ? "sigil-today" : undefined} />;
      })}

      {/* The seam at the top: every ring begins on an anniversary of day 1. */}
      <line x1={500} y1={500 - 230 - 26} x2={500} y2={500 - 414 - 26} stroke="#565B63" strokeWidth={1} strokeDasharray="2 6" />

      <circle cx={500} cy={500} r={196} fill="#0E0F11" stroke="#1C1F23" strokeWidth={1} />
      <text x={500} y={510} textAnchor="middle" className="num" fontSize={124} fill="#C7CAD0" suppressHydrationWarning>
        {left}
      </text>
      <text x={500} y={552} textAnchor="middle" className="num" fontSize={20} letterSpacing={9} fill="#565B63">
        DAYS LEFT
      </text>
      <text x={500} y={376} textAnchor="middle" className="num" fontSize={18} letterSpacing={6} fill="#565B63" suppressHydrationWarning>
        DAY {Math.max(1, Math.min(TOTAL_DAYS, today))} OF {TOTAL_DAYS}
      </text>
      <text x={500} y={596} textAnchor="middle" className="num" fontSize={18} letterSpacing={3} fill="#3E4248" suppressHydrationWarning>
        {elapsedPercent(now, 5)}% GONE
      </text>

      <text x={500} y={1110} textAnchor="middle" className="num" fontSize={28} letterSpacing={7} fill="#8E4A4A">
        {LOCK_LINE}
      </text>
    </svg>
  );
}
