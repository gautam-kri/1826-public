"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { CampaignSheet } from "@/components/goals/CampaignSheet";
import { GoalBar, PaceLine } from "@/components/goals/Billboard";
import { Rolling } from "@/components/today/ScorePanel";
import { RichText } from "@/components/today/RichText";
import { cn } from "@/lib/cn";
import type { GoalCardView } from "@/lib/db/goalsView";
import { skillColour } from "@/lib/life/skills";

const KIND_TITLE: Record<string, string> = { movie: "Films", series: "Series", animation: "Animation" };

function ClassicsList({ items, colour }: { items: GoalCardView[]; colour: string }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "started" | "new" | "done">("all");
  const shown = useMemo(
    () =>
      items.filter((c) => {
        if (query && !c.title.toLowerCase().includes(query.toLowerCase())) return false;
        if (filter === "done") return c.progress >= 1;
        if (filter === "started") return c.progress > 0 && c.progress < 1;
        if (filter === "new") return c.progress === 0;
        return true;
      }),
    [items, query, filter],
  );
  const groups = ["movie", "series", "animation"].map((kind) => ({ kind, list: shown.filter((c) => c.meta.kind === kind) }));

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Find a title"
          className="h-9 w-48 rounded-box border border-border bg-bg px-3 text-sec text-text placeholder:text-text-3"
        />
        {(["all", "started", "new", "done"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={cn("h-9 rounded-box border px-3 text-sec", filter === f ? "border-text-2 text-text" : "border-border text-text-3 hover:text-text-2")}
          >
            {f === "new" ? "not started" : f}
          </button>
        ))}
      </div>
      {groups.map((g) =>
        g.list.length === 0 ? null : (
          <div key={g.kind} className="mb-8">
            <p className="label mb-2">
              {KIND_TITLE[g.kind]} · {g.list.filter((c) => c.progress >= 1).length} of {g.list.length} done
            </p>
            <ul className="grid grid-cols-1 gap-x-6 gap-y-1.5 nav:grid-cols-2">
              {g.list.map((c) => (
                <li key={c.id} className="flex items-center gap-3">
                  <span className={cn("w-0 flex-1 truncate text-sec", c.progress >= 1 ? "text-text-3 line-through" : "text-text-2")}>
                    {c.title} <span className="num text-text-3">{String(c.meta.year ?? "")}</span>
                  </span>
                  <span className="num w-16 shrink-0 text-right text-[11px] text-text-3">{c.measure.replace(" of ", "/").replace(" episodes", " ep").replace(" film", "")}</span>
                  <span className="w-14 shrink-0">
                    <GoalBar progress={c.progress} pace={null} colour={colour} height={4} />
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ),
      )}
    </section>
  );
}

/** The first line of a description, without its list marks, for a part that is closed. */
function firstLine(text: string): string {
  const line = text
    .split(/\n+/)
    .map((l) => l.replace(/^\s*(?:[-*>]|\d+\.)\s*/, "").trim())
    .find(Boolean);
  return line ?? "";
}

/**
 * One part of a goal, and inside it its own parts, as deep as the goal goes
 *: tap to read what it is and the steps, and to open the parts it is
 * made of, until a step is elementary (nothing more to open).
 */
function PartRow({ part, colour, index, depth }: { part: GoalCardView; colour: string; index: number; depth: number }) {
  const [open, setOpen] = useState(false);
  const opens = part.children.length > 0 || Boolean(part.description) || Boolean(part.quote);
  const subtitle = part.tagline ?? (part.description ? firstLine(part.description) : null);
  const top = depth === 0;

  const header = (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex min-w-0 items-baseline gap-2">
          {opens ? (
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className={cn("shrink-0 self-center text-text-3", open && "rotate-90")}>
              <path d="M3 1.5 6.5 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
          ) : (
            <span aria-hidden="true" className="w-[10px] shrink-0" />
          )}
          <span className={cn(top ? "text-body" : "text-sec", part.done ? "text-text-3 line-through" : "text-text")}>{part.title}</span>
        </span>
        <span className="num shrink-0 text-sec text-text-2">{Math.round(part.progress * 1000) / 10}%</span>
      </div>
      {subtitle && !open ? <p className={cn("mt-1 line-clamp-1 pl-[18px] text-text-3", top ? "text-[12px]" : "text-[11px]")}>{subtitle}</p> : null}
      <div className="mt-2 pl-[18px]">
        <GoalBar progress={part.progress} pace={null} colour={colour} height={top ? 6 : 4} delay={0.04 * index} />
      </div>
      <p className={cn("mt-1 pl-[18px] text-text-3", top ? "text-[12px]" : "text-[11px]")}>
        {part.measure}
        {part.reserve ? " · in reserve" : ""}
        {part.childCount > 0 && !/parts|continents/.test(part.measure) ? ` · ${part.childCount} parts` : ""}
      </p>
    </>
  );

  return (
    <motion.li initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(0.3, 0.03 * index) }}>
      <div className={cn(top ? "rounded-box border border-border bg-surface px-4 py-3" : "py-2")}>
        {opens ? (
          <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="block w-full text-left">
            {header}
          </button>
        ) : (
          header
        )}
        {open ? (
          <div className="mt-3 pl-[18px]">
            {part.tagline && part.description ? <p className="mb-2 text-sec text-text-2">{part.tagline}</p> : null}
            {part.description ? <RichText text={part.description} /> : null}
            {part.quote ? (
              <blockquote className="mt-3 border-l-2 pl-3 text-sec italic text-text-2" style={{ borderColor: colour }}>
                {part.quote}
              </blockquote>
            ) : null}
            {part.children.length > 0 ? (
              <ul className="mt-3 flex flex-col border-l pl-3" style={{ borderColor: `color-mix(in srgb, ${colour} 45%, transparent)` }}>
                {part.children.map((c, i) => (
                  <PartRow key={c.id} part={c} colour={colour} index={i} depth={depth + 1} />
                ))}
              </ul>
            ) : null}
            <Link href={`/goals/${part.id}`} className="mt-3 inline-block text-[12px] text-text-3 hover:text-text-2">
              Open its page{part.canPlan ? " (to put it on the timeline)" : ""}
            </Link>
          </div>
        ) : null}
      </div>
    </motion.li>
  );
}

/** One goal: display only, plus putting it on the timeline. */
export function GoalDetail({
  goal,
  campaigns,
  recent,
}: {
  goal: GoalCardView;
  campaigns: Array<{ id: string; title: string; start: string; end: string | null; session: number; of: number; goal: string }>;
  recent: Array<{ id: string; day: string; title: string; minutes: number }>;
}) {
  const [planning, setPlanning] = useState(false);
  const colour = skillColour(goal.skill ?? (goal.category === "career" ? "desk" : goal.category === "vault" ? "vault" : null));
  const isClassics = goal.key === "vault.classics";

  return (
    <div>
      <motion.header initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="relative mb-8 overflow-hidden rounded-box border border-border bg-surface p-6">
        <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[3px]" style={{ background: colour }} />
        <div className="flex flex-wrap items-start justify-between gap-6">
          <div className="min-w-0 max-w-[48ch]">
            <h1 className="text-[24px] leading-tight text-text nav:text-[30px]">{goal.title}</h1>
            {goal.tagline ? <p className="mt-2 text-body text-text-2">{goal.tagline}</p> : null}
          </div>
          <p className="text-right">
            <Rolling value={goal.progress * 100} decimals={goal.progress * 100 < 10 ? 2 : 1} className="num text-[52px] leading-none text-text" />
            <span className="num text-body text-text-3">%</span>
          </p>
        </div>
        <div className="mt-6">
          <GoalBar progress={goal.progress} pace={goal.pace} colour={colour} height={14} />
          <p className="mt-2 flex flex-wrap justify-between gap-2 text-sec text-text-3">
            <span>{goal.measure}</span>
            <PaceLine progress={goal.progress} pace={goal.pace} />
          </p>
        </div>
        {goal.quote ? <blockquote className="mt-6 border-l-2 pl-4 text-body italic leading-relaxed text-text-2" style={{ borderColor: colour }}>{goal.quote}</blockquote> : null}
        {goal.description ? <RichText text={goal.description} className="mt-5" /> : null}
        {goal.canPlan ? (
          <button
            type="button"
            onClick={() => setPlanning(true)}
            className="mt-6 h-11 rounded-box border px-4 text-body text-text hover:bg-surface-2"
            style={{ borderColor: colour }}
          >
            Put it on the timeline
          </button>
        ) : null}
      </motion.header>

      {campaigns.length > 0 ? (
        <section className="mb-8">
          <p className="label mb-2">on the timeline</p>
          <ul className="flex flex-col gap-1">
            {campaigns.map((c) => (
              <li key={c.id} className="text-sec text-text-2">
                {c.title}
                <span className="num text-text-3">
                  {" "}
                  · session {c.session} of {c.of} · {c.start.slice(8, 10)}/{c.start.slice(5, 7)}
                  {c.end ? ` to ${c.end.slice(8, 10)}/${c.end.slice(5, 7)}` : " until done"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {goal.meter ? (
        <section className="mb-8 rounded-box border border-border bg-surface p-5">
          <p className="label mb-3">
            {goal.meter.title}: <span className="num text-text">{goal.meter.points}</span> of 100, target {goal.meter.target}
          </p>
          <ul className="flex flex-col gap-2">
            {goal.meter.parts.map((p, i) => (
              <li key={p.label} className="flex items-center gap-3">
                <span className="w-0 flex-1 text-sec text-text-2">{p.label}</span>
                <span className="w-24 shrink-0">
                  <GoalBar progress={p.points / p.max} pace={null} colour={colour} height={5} delay={0.04 * i} />
                </span>
                <span className="num w-14 shrink-0 text-right text-[12px] text-text-3">
                  {p.points}/{p.max}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {isClassics ? (
        <ClassicsList items={goal.children} colour={colour} />
      ) : goal.children.length > 0 ? (
        <section className="mb-8">
          <p className="label mb-3">what it is made of · tap a part to open it</p>
          <ul className="flex flex-col gap-2">
            {goal.children.map((c, i) => (
              <PartRow key={c.id} part={c} colour={colour} index={i} depth={0} />
            ))}
          </ul>
        </section>
      ) : null}

      {recent.length > 0 ? (
        <section className="mb-10">
          <p className="label mb-2">lately</p>
          <ul className="flex flex-col gap-1">
            {recent.map((r) => (
              <li key={r.id} className="flex gap-3 text-sec text-text-3">
                <span className="num w-12 shrink-0">
                  {r.day.slice(8, 10)}/{r.day.slice(5, 7)}
                </span>
                <span className="text-text-2">{r.title}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {goal.canPlan ? <CampaignSheet open={planning} goal={goal} onClose={() => setPlanning(false)} /> : null}
    </div>
  );
}
