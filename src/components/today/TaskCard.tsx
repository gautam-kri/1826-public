"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";

import { LOCALE } from "@/config/owner";
import { RichText } from "@/components/today/RichText";
import { cn } from "@/lib/cn";
import { formatClock } from "@/lib/engine/dates";
import { skillColour } from "@/lib/life/skills";
import type { TodayTask } from "@/lib/life/types";

function length(minutes: number): string {
  if (minutes === 0) return "";
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m}` : `${h} h`;
}

function pct(n: number): string {
  if (Math.abs(n) < 0.005) return "a sliver";
  if (Math.abs(n) < 0.1) return `${n.toFixed(2)}%`;
  return `${n.toFixed(1)}%`;
}

/** The box: fills with the goal's colour and draws its tick. */
export function Checkbox({
  checked,
  colour,
  onClick,
  label,
  disabled,
}: {
  checked: boolean;
  colour: string;
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <motion.button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      whileTap={{ scale: 0.82 }}
      animate={checked ? { scale: [1, 1.22, 1] } : { scale: 1 }}
      transition={{ duration: 0.32, ease: "easeOut" }}
      className="relative mt-0.5 grid size-7 shrink-0 place-items-center rounded-box border"
      style={{ borderColor: checked ? colour : "var(--text-3)", background: checked ? colour : "transparent" }}
    >
      <svg viewBox="0 0 20 20" className="size-4" aria-hidden="true">
        <motion.path
          d="M4 10.5 L8.2 14.5 L16 6"
          fill="none"
          stroke="var(--bg)"
          strokeWidth={2.6}
          strokeLinecap="square"
          initial={false}
          animate={{ pathLength: checked ? 1 : 0, opacity: checked ? 1 : 0 }}
          transition={{ duration: 0.28, ease: "easeOut", delay: checked ? 0.05 : 0 }}
        />
      </svg>
    </motion.button>
  );
}

export function TaskCard({
  task,
  bare = false,
  expanded,
  onToggle,
  onTick,
  onValue,
  onRemove,
  onAsk,
  busy,
  float,
}: {
  task: TodayTask;
  /** The pre-season's list: no clock, no XP, nothing "carried over". */
  bare?: boolean;
  expanded: boolean;
  onToggle: () => void;
  onTick: (task: TodayTask, rect: DOMRect) => void;
  onValue: (task: TodayTask, value: number, rect: DOMRect) => void;
  onRemove: (task: TodayTask) => void;
  onAsk: (task: TodayTask) => void;
  busy: boolean;
  /** A tick just landed: show what it earned. */
  float: { key: number; text: string; crit: boolean } | null;
}) {
  const [draft, setDraft] = useState(task.value === null ? "" : String(task.value));
  const colour = skillColour(task.goal?.skill ?? (task.source === "desk" ? "desk" : null));
  const numeric = task.kind !== "task";
  const missed = numeric && task.value !== null && !task.done;

  function boxClicked(e: React.MouseEvent<HTMLButtonElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    if (numeric && !task.done) {
      // A number task needs its number first.
      if (!expanded) onToggle();
      return;
    }
    onTick(task, rect);
  }

  function saveValue(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = Number(draft);
    if (!draft.trim() || Number.isNaN(value)) return;
    onValue(task, value, e.currentTarget.getBoundingClientRect());
  }

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -24, transition: { duration: 0.18 } }}
      transition={{ type: "spring", stiffness: 420, damping: 36 }}
      className={cn(
        "relative overflow-hidden rounded-box border bg-surface",
        task.done ? "border-border/60" : "border-border",
      )}
      style={task.done ? { boxShadow: "none" } : undefined}
    >
      {/* A thin bar in the goal's colour along the left edge. */}
      <motion.span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-[3px]"
        style={{ background: colour }}
        animate={{ opacity: task.done ? 0.35 : 0.9 }}
      />
      <div className="flex items-start gap-3 py-3 pl-4 pr-3">
        {bare ? null : (
          <span className="num w-11 shrink-0 pt-1.5 text-[12px] text-text-3">
            {task.startMin === null ? "all day" : formatClock(task.startMin)}
          </span>
        )}
        <Checkbox checked={task.done} colour={colour} onClick={boxClicked} label={task.title} disabled={busy} />
        <button type="button" onClick={onToggle} className="min-w-0 flex-1 text-left" aria-expanded={expanded}>
          <motion.p
            animate={{ opacity: task.done ? 0.45 : 1 }}
            className={cn("text-body leading-snug text-text", task.done && "line-through decoration-text-3")}
          >
            {task.title}
          </motion.p>
          <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-text-3">
            {length(task.minutes) ? <span className="num">{length(task.minutes)}</span> : null}
            {task.goal ? (
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2" style={{ background: colour }} />
                {task.goal.rootTitle}
              </span>
            ) : null}
            {task.carriedFrom && !bare ? <span className="text-c-warn">carried over</span> : null}
            {missed ? <span className="text-c-danger">missed the line</span> : null}
            {numeric && task.value !== null ? (
              <span className="num">
                {task.value.toLocaleString(LOCALE)} {task.target?.unit ?? ""}
              </span>
            ) : null}
          </span>
        </button>
        {bare ? null : (
          <span className={cn("num shrink-0 pt-1 text-[12px]", task.done ? "text-xp" : "text-text-3")}>
            +{task.done && task.crit ? task.xp * 2 : task.xp}
          </span>
        )}
      </div>

      <AnimatePresence>
        {float ? (
          <motion.span
            key={float.key}
            initial={{ opacity: 0, y: 6, scale: 0.9 }}
            animate={{ opacity: [0, 1, 1, 0], y: -26, scale: float.crit ? 1.25 : 1 }}
            transition={{ duration: 1.1, ease: "easeOut" }}
            className={cn(
              "num pointer-events-none absolute right-3 top-1 text-[13px] font-semibold",
              float.crit ? "text-xp" : "text-c-ok",
            )}
          >
            {float.text}
          </motion.span>
        ) : null}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {expanded ? (
          <motion.div
            key="more"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ type: "spring", stiffness: 380, damping: 38 }}
            className="overflow-hidden"
          >
            <div className={cn("flex flex-col gap-4 border-t border-border px-4 py-4", bare ? "sm:pl-[3.5rem]" : "sm:pl-[4.75rem]")}>
              {numeric ? (
                <form onSubmit={saveValue} className="flex flex-wrap items-end gap-2">
                  <label className="flex flex-col gap-1">
                    <span className="label">{task.target?.label ?? "Your number"}</span>
                    <input
                      inputMode="decimal"
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      className="num h-10 w-36 rounded-box border border-border bg-bg px-3 text-body text-text outline-none focus:border-text-2"
                      placeholder={task.target?.max ? `under ${task.target.max}` : task.target?.min ? `${task.target.min}+` : ""}
                    />
                  </label>
                  {task.target?.unit ? <span className="pb-2.5 text-sec text-text-3">{task.target.unit}</span> : null}
                  <button
                    type="submit"
                    disabled={busy || !draft.trim()}
                    className="h-10 rounded-box border border-text-2 px-4 text-sec text-text hover:bg-surface-2 disabled:opacity-40"
                  >
                    Save
                  </button>
                  {task.target?.max ? (
                    <p className="w-full text-[12px] text-text-3">
                      At or under {task.target.max.toLocaleString(LOCALE)} ticks it. Over, and the next three days get a little tighter.
                    </p>
                  ) : task.target?.min ? (
                    <p className="w-full text-[12px] text-text-3">Ticks at {task.target.min} or better.</p>
                  ) : null}
                </form>
              ) : null}

              {task.substeps.length > 0 ? (
                <ol className="flex flex-col gap-2">
                  {task.substeps.map((step, i) => (
                    <motion.li
                      key={i}
                      initial={{ opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.03 * i }}
                      className="flex gap-3 text-sec text-text"
                    >
                      <span className="num mt-px grid size-5 shrink-0 place-items-center rounded-box border border-border text-[11px] text-text-3">
                        {i + 1}
                      </span>
                      <span className="leading-relaxed">{step}</span>
                    </motion.li>
                  ))}
                </ol>
              ) : null}

              {task.details ? <RichText text={task.details} /> : null}

              <p className="text-[12px] leading-relaxed text-text-3">
                {task.goal ? (
                  <>
                    Works toward <span style={{ color: colour }}>{task.goal.path}</span>:{" "}
                    {task.done ? "added" : "adds"} {pct(task.goal.goalPct)} of that goal
                    {Math.abs(task.goal.rootPct - task.goal.goalPct) > 0.001 ? `, ${pct(task.goal.rootPct)} of ${task.goal.rootTitle}` : ""}.{" "}
                    {task.goal.rootTitle} stands at <span className="num">{(task.goal.rootProgress * 100).toFixed(1)}%</span>.
                  </>
                ) : (
                  "Not tied to a goal: it counts toward today, not toward a bar."
                )}
              </p>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onAsk(task)}
                  className="h-8 rounded-box border border-border px-3 text-[12px] text-text-2 hover:border-text-3 hover:text-text"
                >
                  Ask Butler to change this
                </button>
                {task.removable ? (
                  <button
                    type="button"
                    onClick={() => onRemove(task)}
                    className="h-8 rounded-box border border-border px-3 text-[12px] text-c-danger hover:border-c-danger"
                  >
                    Remove
                  </button>
                ) : null}
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </motion.li>
  );
}
