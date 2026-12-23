"use client";

import { motion } from "motion/react";
import Link from "next/link";

import { LAST_DATE_LABEL } from "@/lib/constants";
import { Rolling } from "@/components/today/ScorePanel";
import { cn } from "@/lib/cn";
import type { GoalCardView } from "@/lib/db/goalsView";
import { skillColour } from "@/lib/life/skills";

/** The bar every goal gets: it fills on arrival; a thin line marks where it should be by now. */
export function GoalBar({ progress, pace, colour, height = 10, delay = 0 }: { progress: number; pace: number | null; colour: string; height?: number; delay?: number }) {
  return (
    <div className="relative overflow-hidden rounded-box bg-surface-2" style={{ height }}>
      <motion.div
        className="absolute inset-y-0 left-0"
        style={{ background: colour }}
        initial={{ width: 0 }}
        animate={{ width: `${Math.max(progress > 0 ? 0.6 : 0, progress * 100)}%` }}
        transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1], delay }}
      />
      {pace !== null ? (
        <span aria-hidden="true" className="absolute inset-y-0 w-0.5 bg-text" style={{ left: `${Math.min(99.5, pace * 100)}%`, opacity: 0.55 }} />
      ) : null}
    </div>
  );
}

export function PaceLine({ progress, pace }: { progress: number; pace: number | null }) {
  if (pace === null) return null;
  const diff = (progress - pace) * 100;
  if (Math.abs(diff) < 0.05) return <span className="text-text-3">on pace</span>;
  return diff > 0 ? (
    <span className="text-c-ok">ahead of pace by {diff.toFixed(1)}%</span>
  ) : (
    <span className="text-c-danger">behind pace by {Math.abs(diff).toFixed(1)}%</span>
  );
}

function pct(p: number): string {
  return p >= 0.999 ? "100" : (p * 100).toFixed(p * 100 < 10 ? 2 : 1);
}

function Card({ goal, index }: { goal: GoalCardView; index: number }) {
  const colour = skillColour(goal.skill);
  return (
    <motion.li
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.06 * index, type: "spring", stiffness: 260, damping: 26 }}
      whileHover={{ y: -3 }}
    >
      <Link href={`/goals/${goal.id}`} className="group relative block h-full overflow-hidden rounded-box border border-border bg-surface p-5 transition-colors hover:border-text-3">
        <span aria-hidden="true" className="absolute inset-x-0 top-0 h-[3px]" style={{ background: colour }} />
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-[19px] leading-tight text-text nav:text-[21px]">{goal.title}</h3>
            {goal.tagline ? <p className="mt-1.5 text-sec leading-relaxed text-text-3">{goal.tagline}</p> : null}
          </div>
          <p className="shrink-0 text-right">
            <Rolling value={Number(pct(goal.progress))} decimals={goal.progress * 100 < 10 ? 2 : 1} className="num text-[34px] leading-none text-text" />
            <span className="num text-sec text-text-3">%</span>
          </p>
        </div>

        <div className="mt-4">
          <GoalBar progress={goal.progress} pace={goal.pace} colour={colour} delay={0.06 * index} />
          <p className="mt-1.5 flex flex-wrap justify-between gap-2 text-[12px] text-text-3">
            <span>{goal.measure}</span>
            <PaceLine progress={goal.progress} pace={goal.pace} />
          </p>
        </div>

        {goal.meter ? (
          <div className="mt-4 flex flex-col gap-1">
            {goal.meter.parts.map((p) => (
              <div key={p.label} className="flex items-center gap-3 text-[12px] text-text-3">
                <span className="w-0 flex-1 truncate">{p.label}</span>
                <span className="num">
                  {p.points}/{p.max}
                </span>
              </div>
            ))}
          </div>
        ) : goal.children.length > 0 ? (
          <ul className="mt-4 flex flex-col gap-2">
            {goal.children.slice(0, 5).map((c) => (
              <li key={c.id} className="flex items-center gap-3">
                <span className={cn("w-0 flex-1 truncate text-[12px]", c.done ? "text-text-3 line-through" : "text-text-2")}>{c.title}</span>
                <span className="w-16 shrink-0">
                  <GoalBar progress={c.progress} pace={null} colour={colour} height={4} delay={0.3 + 0.06 * index} />
                </span>
                <span className="num w-10 shrink-0 text-right text-[11px] text-text-3">{Math.round(c.progress * 100)}%</span>
              </li>
            ))}
            {goal.childCount > 5 ? <li className="text-[12px] text-text-3">and {goal.childCount - 5} more</li> : null}
          </ul>
        ) : null}
      </Link>
    </motion.li>
  );
}

const SECTIONS: Array<{ key: "main" | "career" | "vault"; title: string; subtitle: string }> = [
  { key: "main", title: "Main", subtitle: `Before ${LAST_DATE_LABEL}. The line on each bar is where it should be by now.` },
  { key: "career", title: "Career", subtitle: "The Desk plan: a studio placement, then a staff desk." },
  { key: "vault", title: "Vault", subtitle: "In reserve, for free days. Put one on the timeline from its page." },
];

/** The Goals tab: a billboard. Editing lives in Settings. */
export function Billboard({ goals }: { goals: Record<"main" | "career" | "vault", GoalCardView[]> }) {
  return (
    <div className="flex flex-col gap-12">
      {SECTIONS.map((section) => (
        <section key={section.key}>
          <div className="mb-4">
            <h2 className="num text-[13px] uppercase tracking-[0.3em] text-text-2">{section.title}</h2>
            <p className="mt-1 text-sec text-text-3">{section.subtitle}</p>
          </div>
          {goals[section.key].length === 0 ? (
            <p className="text-sec text-text-3">Nothing here yet. Add one in Settings → Goals.</p>
          ) : (
            <ul className={cn("grid gap-3", section.key === "career" ? "grid-cols-1" : "grid-cols-1 nav:grid-cols-2")}>
              {goals[section.key].map((g, i) => (
                <Card key={g.id} goal={g} index={i} />
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
