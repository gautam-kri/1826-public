"use client";

import { GAME_START_LABEL } from "@/lib/constants";
import type { DeviceStatus } from "@/lib/butler/status";
import { TOTAL_DAYS } from "@/lib/constants";
import { dayIndex } from "@/lib/engine/dates";
import { HOME_LINE } from "@/lib/lines";

/**
 * The home screen: the bloom, for the day, where the lock screen's
 * sigil is for the whole plan. Today as the app's
 * rosette, ten petals through a breathing heart, lit in opposite pairs as the
 * list gets done and turning once in ten minutes; round it a ring of the goals
 * each arc as full as its goal; the level above; today's percent,
 * the week as seven diamonds, the line to embody and what is next below; and
 * a fixed line at the foot, in green (lib/lines.ts).
 */

const PETALS = ["#5FB47F", "#5B85C4", "#C47FB0", "#C96A68", "#D9DCE2"];
/** Each petal with its opposite, round from the top. */
const LIGHT_ORDER = [0, 5, 1, 6, 2, 7, 3, 8, 4, 9];
const DAY: Record<string, string> = { g: "#5FB47F", b: "#5B85C4", p: "#C47FB0", r: "#5B3F41", t: "#E6E8EC", f: "#1B1E22", q: "#1B1E22", m: "#CFB759", n: "#1B1E22" };

/** Server and browser disagree in the last digit of cos and sin: round, so the page hydrates. */
const r2 = (v: number) => Math.round(v * 100) / 100;

const CX = 500;
const CY = 560;
const PETAL_R = 170;
const RING_R = 420;
const HALO_R = 470;

function diamond(x: number, y: number, half: number): string {
  return `${r2(x)},${r2(y - half)} ${r2(x + half)},${r2(y)} ${r2(x)},${r2(y + half)} ${r2(x - half)},${r2(y)}`;
}

/** An arc of the ring from `start` degrees (0 at the top, clockwise) through `sweep`. */
function arc(start: number, sweep: number): string {
  const a0 = ((start - 90) * Math.PI) / 180;
  const a1 = ((start + sweep - 90) * Math.PI) / 180;
  const x0 = CX + Math.cos(a0) * RING_R;
  const y0 = CY + Math.sin(a0) * RING_R;
  const x1 = CX + Math.cos(a1) * RING_R;
  const y1 = CY + Math.sin(a1) * RING_R;
  return `M ${r2(x0)} ${r2(y0)} A ${RING_R} ${RING_R} 0 ${sweep > 180 ? 1 : 0} 1 ${r2(x1)} ${r2(y1)}`;
}

/** Words in lines of at most `width` characters, at most `limit` lines. */
function wrap(text: string, width: number, limit: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.trim().split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (next.length <= width || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= limit) return lines;
  const kept = lines.slice(0, limit);
  kept[limit - 1] = `${kept[limit - 1].replace(/\s*\S*$/, "")}…`;
  return kept;
}

export function Bloom({ nowMs, status }: { nowMs: number; status: DeviceStatus | null }) {
  const list = status?.list ?? null;
  const completion = Math.max(0, Math.min(1, list?.completion ?? 0));
  const lit = completion * 10;
  const started = status?.started ?? true;
  const today = Math.max(1, Math.min(TOTAL_DAYS, dayIndex(new Date(nowMs))));
  const goals = status?.goals ?? [];

  const above = !status ? "1826" : !started ? `THE GAME BEGINS ON ${GAME_START_LABEL.toUpperCase()}` : `LEVEL ${status.rank.level} · ${status.rank.title.toUpperCase()}`;
  const percentColour = list ? (list.ratio >= 1 ? "#5FB47F" : list.ratio >= 0.5 ? "#5B85C4" : "#C7CAD0") : "#C7CAD0";

  let y = CY + 548;
  const percentY = y;
  y += 38;
  const labelY = y;
  y += 52;
  const weekY = y;
  y += 56;
  const quoteLines = status?.quote ? wrap(status.quote, 44, 3) : [];
  const quoteY = y;
  y += quoteLines.length * 38 + (quoteLines.length ? 4 : 0);
  const nextY = y + 6;
  const next = list?.next && !status?.onLeave ? `NEXT · ${list.next.at ? `${list.next.at} ` : ""}${list.next.title.toUpperCase()}` : null;

  return (
    <svg viewBox="0 0 1000 1500" className="h-full w-full" role="img" aria-label={above}>
      {/* The halo: a faint circle and ten small diamonds, one for each petal, turning slowly. */}
      <g className="sigil-turn" style={{ transformOrigin: `${CX}px ${CY}px` }}>
        <circle cx={CX} cy={CY} r={HALO_R} fill="none" stroke="#2A2D32" strokeWidth={1.2} />
        {Array.from({ length: 10 }, (_, i) => {
          const a = -Math.PI / 2 + (2 * Math.PI * i) / 10;
          return <polygon key={i} points={diamond(CX + Math.cos(a) * HALO_R, CY + Math.sin(a) * HALO_R, 6)} fill="#2A2D32" />;
        })}
      </g>

      {/* The main goals: each arc as full as its goal. */}
      {goals.map((g, i) => {
        const span = 360 / goals.length;
        const start = i * span + 3.5;
        const sweep = span - 7;
        const p = Math.max(0, Math.min(1, g.progress));
        return (
          <g key={g.title}>
            <path d={arc(start, sweep)} fill="none" stroke="#1B1E22" strokeWidth={9} />
            {p > 0 ? <path d={arc(start, Math.max(1.5, sweep * p))} fill="none" stroke={g.colour} strokeWidth={9} /> : null}
          </g>
        );
      })}

      {/* Today: ten petals through the heart, lit in opposite pairs as the list gets done. */}
      <g className="sigil-turn" style={{ transformOrigin: `${CX}px ${CY}px` }}>
        {Array.from({ length: 10 }, (_, i) => {
          const a = -Math.PI / 2 + (2 * Math.PI * i) / 10;
          return <circle key={`d${i}`} cx={r2(CX + Math.cos(a) * PETAL_R)} cy={r2(CY + Math.sin(a) * PETAL_R)} r={PETAL_R} fill="none" stroke="#25292F" strokeWidth={4} />;
        })}
        {Array.from({ length: 10 }, (_, i) => {
          const share = Math.max(0, Math.min(1, lit - LIGHT_ORDER.indexOf(i)));
          if (share <= 0) return null;
          const a = -Math.PI / 2 + (2 * Math.PI * i) / 10;
          return (
            <circle
              key={`l${i}`}
              cx={r2(CX + Math.cos(a) * PETAL_R)}
              cy={r2(CY + Math.sin(a) * PETAL_R)}
              r={PETAL_R}
              fill="none"
              stroke={PETALS[i % 5]}
              strokeOpacity={0.9 * share}
              strokeWidth={4}
            />
          );
        })}
      </g>
      <polygon points={diamond(CX, CY, 15 + 7 * completion)} fill="#F2F2F2" className="sigil-today" />

      {/* Above: who he is becoming. */}
      <text x={CX} y={CY - 520} textAnchor="middle" className="num" fontSize={26} letterSpacing={8} fill="#8A8F98">
        {above}
      </text>

      {/* Below: today's percent, the week, the line to embody, what is next. */}
      {status?.onLeave ? (
        <text x={CX} y={percentY} textAnchor="middle" className="num" fontSize={40} letterSpacing={12} fill={status.sick ? "#CFB759" : "#C47FB0"}>
          {status.sick ? "SICK" : "ON LEAVE"}
        </text>
      ) : list ? (
        <>
          <text x={CX} y={percentY} textAnchor="middle" className="num" fontSize={64} fill={percentColour}>
            {Math.floor(completion * 100)}%
          </text>
          <text x={CX} y={labelY} textAnchor="middle" className="num" fontSize={19} letterSpacing={5} fill="#565B63">
            {started ? `OF TODAY · ${list.done} OF ${list.total} DONE` : `${list.done} OF ${list.total} DONE BEFORE ${GAME_START_LABEL.toUpperCase()}`}
          </text>
        </>
      ) : null}

      {Array.from({ length: 7 }, (_, k) => {
        const day = today - 6 + k;
        const code = day < 1 ? "f" : status?.codes && status.codes.length >= day ? status.codes[day - 1] : day === today ? "t" : day < today ? "r" : "f";
        return <polygon key={k} points={diamond(CX + (k - 3) * 42, weekY, 10)} fill={DAY[code] ?? DAY.f} className={code === "t" ? "sigil-today" : undefined} />;
      })}

      {quoteLines.map((line, i) => (
        <text key={i} x={CX} y={quoteY + i * 38} textAnchor="middle" fontSize={27} fontStyle="italic" fontFamily="Georgia, serif" fill="#8A8F98">
          {line}
        </text>
      ))}
      {next ? (
        <text x={CX} y={nextY} textAnchor="middle" className="num" fontSize={19} letterSpacing={3} fill="#565B63">
          {next.length > 60 ? `${next.slice(0, 59)}…` : next}
        </text>
      ) : null}

      {/* At the foot, in green: the lock screen's red line, answered. */}
      <text x={CX} y={1460} textAnchor="middle" className="num" fontSize={26} letterSpacing={7} fill="#4F8A68">
        {HOME_LINE}
      </text>
    </svg>
  );
}
