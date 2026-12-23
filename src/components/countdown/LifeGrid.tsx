"use client";

import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";

import { START_DATE, TOTAL_DAYS } from "@/lib/constants";
import { addDays, dayIndex, formatDayLabel } from "@/lib/engine/dates";
import { useNow } from "@/store/tick";

/** Half the tooltip's width, so it is kept inside the grid near either edge. */
const TOOLTIP_HALF_WIDTH = 110;

export interface LifeGridProps {
  serverNowMs: number;
  /** One character a day (gridCodes): g green, b blue, r red, p leave, t today, f to come, q leave to come. */
  codes?: string;
  /** Each past day's completion in percent, -1 where there was no list. */
  percents?: number[];
}

interface Hover {
  day: string;
  index: number;
  x: number;
  y: number;
}

const CLASS: Record<string, string> = {
  g: "bg-day-green hover:brightness-125",
  b: "bg-day-blue hover:brightness-125",
  r: "bg-day-red hover:brightness-125",
  p: "bg-day-pink hover:brightness-125",
  q: "bg-day-pink/35",
  m: "bg-day-sick hover:brightness-125",
  n: "bg-day-sick/35",
  f: "bg-surface-2",
};

/**
 * 1826 squares. A day with every task ticked is green, half of them or
 * more blue, fewer red, leave pink; today pulses white; the rest wait in grey. Hovering or
 * tapping a square says which day it was and how much of it was done; today's
 * opens the checklist.
 */
export function LifeGrid({ serverNowMs, codes, percents }: LifeGridProps) {
  const router = useRouter();
  const nowMs = useNow(serverNowMs);
  const today = dayIndex(new Date(nowMs));
  const gridRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<Hover | null>(null);

  const squares = useMemo(() => {
    const nodes = new Array<React.ReactElement>(TOTAL_DAYS);
    for (let i = 0; i < TOTAL_DAYS; i++) {
      const index = i + 1;
      const day = addDays(START_DATE, i);
      let code = codes?.[i] ?? (index < today ? "r" : index === today ? "t" : "f");
      // The page may be older than midnight: the day that is today now pulses.
      if (index === today && code !== "p" && code !== "m") code = "t";
      else if (index < today && (code === "t" || code === "f")) code = "r";
      nodes[i] = (
        <div
          key={day}
          data-day={day}
          data-index={index}
          className={
            code === "t"
              ? "aspect-square cursor-pointer animate-today-pulse bg-text"
              : `aspect-square ${code === "f" || code === "q" || code === "n" ? "" : "cursor-pointer "}${CLASS[code] ?? CLASS.f}`
          }
        />
      );
    }
    return nodes;
  }, [today, codes]);

  function show(target: EventTarget) {
    const grid = gridRef.current;
    const square = (target as HTMLElement).closest<HTMLElement>("[data-day]");
    if (!grid || !square) return;
    const day = square.dataset.day!;
    const box = grid.getBoundingClientRect();
    const cell = square.getBoundingClientRect();
    const centre = cell.left + cell.width / 2 - box.left;
    setHover({
      day,
      index: Number(square.dataset.index),
      x: Math.min(Math.max(centre, TOOLTIP_HALF_WIDTH), box.width - TOOLTIP_HALF_WIDTH),
      y: cell.top - box.top,
    });
  }

  const hoverPercent = hover ? (percents?.[hover.index - 1] ?? -1) : -1;
  const hoverCode = hover ? (codes?.[hover.index - 1] ?? "") : "";
  const blue = codes ? [...codes].filter((c) => c === "b").length : 0;
  const green = codes ? [...codes].filter((c) => c === "g").length : 0;
  const pink = codes ? [...codes].filter((c) => c === "p").length : 0;
  const red = codes ? [...codes].filter((c) => c === "r").length : 0;
  const sick = codes ? [...codes].filter((c) => c === "m").length : 0;

  return (
    // The opening intro colours its circle from these codes when it plays over /now.
    <section className="mb-10" data-day-codes={codes ?? undefined}>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-3">
        <span className="label">1826 days</span>
        <span className="num flex gap-3 text-sec text-text-3" suppressHydrationWarning>
          {green > 0 ? <span className="text-day-green">{green} green</span> : null}
          <span className="text-day-blue">{blue} blue</span>
          <span className="text-day-red">{red} red</span>
          <span className="text-day-pink">{pink} lore</span>
          {sick > 0 ? <span className="text-day-sick">{sick} sick</span> : null}
          <span>{Math.max(0, TOTAL_DAYS - today + 1)} left</span>
        </span>
      </div>

      <div className="relative">
        <div
          ref={gridRef}
          aria-label="Every day of the plan"
          className="grid grid-cols-[repeat(36,minmax(0,1fr))] gap-[1.5px] sm:grid-cols-[repeat(60,minmax(0,1fr))] sm:gap-[2px] nav:grid-cols-[repeat(70,minmax(0,1fr))]"
          onPointerOver={(e) => {
            if (e.pointerType !== "touch") show(e.target);
          }}
          onPointerLeave={() => setHover(null)}
          onClick={(e) => {
            const el = (e.target as HTMLElement).closest<HTMLElement>("[data-day]");
            if (!el) return;
            if (Number(el.dataset.index) === today) router.push("/today");
            else show(e.target);
          }}
        >
          {squares}
        </div>

        {hover ? (
          <div
            role="tooltip"
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-box border border-border bg-surface px-2 py-1 text-sec"
            style={{ left: hover.x, top: hover.y - 6 }}
          >
            <span className="num text-text">{formatDayLabel(hover.day)}</span>
            <span className="num text-text-3"> · day {hover.index}</span>
            {hoverCode === "p" || hoverCode === "q" ? (
              <span className="text-day-pink"> · leave</span>
            ) : hoverCode === "m" || hoverCode === "n" ? (
              <span className="text-day-sick"> · sick</span>
            ) : hoverPercent >= 0 ? (
              <span className="text-text-3">
                {" · "}
                <span className="num">{hoverPercent}%</span> done
              </span>
            ) : hover.index < today ? (
              <span className="text-text-3"> · no list</span>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
