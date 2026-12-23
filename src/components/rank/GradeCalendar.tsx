"use client";

import { useMemo, useState } from "react";

import { cn } from "@/lib/cn";
import { START_DATE } from "@/lib/constants";
import { addDays } from "@/lib/engine/dates";
import { isoWeekday } from "@/lib/engine/classes";

export interface CalendarDay {
  day: string;
  grade: string;
  colour: string;
  completion: number;
  chest: boolean;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function monthOf(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

function shiftMonth(month: string, by: number): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7)) - 1 + by;
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return `${yy}-${String(mm + 1).padStart(2, "0")}-01`;
}

/** A month of grades: S to D on blue and red, leave in pink, chests marked. */
export function GradeCalendar({ days, today }: { days: CalendarDay[]; today: string }) {
  const byDay = useMemo(() => new Map(days.map((d) => [d.day, d])), [days]);
  const [month, setMonth] = useState(monthOf(today));
  const first = monthOf(START_DATE);
  const last = monthOf(today);

  const cells: Array<{ day: string | null }> = [];
  const lead = isoWeekday(month) - 1;
  for (let i = 0; i < lead; i++) cells.push({ day: null });
  for (let d = month; d.slice(0, 7) === month.slice(0, 7); d = addDays(d, 1)) cells.push({ day: d });

  return (
    <div>
      <div className="mb-3 flex items-center gap-3">
        <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} disabled={month <= first} className="num h-8 w-8 rounded-box border border-border text-text-2 disabled:opacity-30" aria-label="Previous month">
          ‹
        </button>
        <span className="num w-24 text-center text-sec text-text">
          {MONTHS[Number(month.slice(5, 7)) - 1]} {month.slice(0, 4)}
        </span>
        <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= last} className="num h-8 w-8 rounded-box border border-border text-text-2 disabled:opacity-30" aria-label="Next month">
          ›
        </button>
      </div>
      <div className="grid max-w-[420px] grid-cols-7 gap-1.5">
        {["M", "T", "W", "T", "F", "S", "S"].map((w, i) => (
          <span key={i} className="num text-center text-[11px] text-text-3">
            {w}
          </span>
        ))}
        {cells.map((c, i) => {
          if (!c.day) return <span key={`x${i}`} />;
          const d = byDay.get(c.day);
          const future = c.day > today;
          const colour = d?.colour ?? (future ? "future" : "none");
          const bg =
            colour === "green"
              ? "color-mix(in srgb, var(--day-green) 80%, var(--bg))"
              : colour === "blue"
              ? `color-mix(in srgb, var(--day-blue) ${d?.grade === "S" ? 85 : d?.grade === "A" ? 65 : d?.grade === "B" ? 48 : 32}%, var(--bg))`
              : colour === "red"
                ? "color-mix(in srgb, var(--day-red) 45%, var(--bg))"
                : colour === "leave"
                  ? "color-mix(in srgb, var(--day-pink) 55%, var(--bg))"
                  : colour === "sick"
                    ? "color-mix(in srgb, var(--day-sick) 55%, var(--bg))"
                    : "var(--surface-2)";
          return (
            <div
              key={c.day}
              title={d ? `${c.day}: ${Math.round(d.completion * 100)}%${d.chest ? ", chest" : ""}` : c.day}
              className={cn(
                "num relative grid aspect-square place-items-center rounded-box text-[12px]",
                colour === "today" && "border border-c-ok text-c-ok",
                future && "opacity-40",
                colour === "green" ? "text-[#10140f]" : "text-text",
              )}
              style={{ background: colour === "today" ? "transparent" : bg }}
            >
              {colour === "green" || colour === "blue" || colour === "red" ? d?.grade : colour === "today" ? "·" : ""}
              {d?.chest ? <span aria-hidden="true" className="absolute right-0.5 top-0.5 h-1.5 w-1.5 bg-xp" /> : null}
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-[12px] text-text-3">Green: every task ticked (S). Blue: half the tasks or more; red: fewer. The letter is the time done: A 85%, B 70%, C half, D under. A gold corner is a chest. Pink is leave; yellow, a sick day.</p>
    </div>
  );
}
