"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, useTransition } from "react";

import { addTask } from "@/app/today/actions";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { readJson } from "@/components/ui/retry";
import type { Effect } from "@/lib/engine/goals";
import type { GoalOptionView } from "@/lib/life/types";

interface Judged {
  title: string;
  goalId: string | null;
  goalPath: string | null;
  minutes: number;
  effects: Effect[];
  substeps: string[];
  details: string | null;
  note: string | null;
  goalPct: number;
}

const EXAMPLES = {
  add: "call Aunt Wilhelmina · 40 min go problems · sketch the harbour map",
  log: "watched a chapter of Fantômas · 2 letters to studios · 45 min ukulele",
};

/**
 * Adding to today, or logging something already done. He types a few
 * words; 1826 says which goal it serves and how much; he confirms.
 */
export function AddSheet({
  open,
  mode,
  goals,
  onClose,
  onDone,
}: {
  open: boolean;
  mode: "add" | "log";
  goals: GoalOptionView[];
  onClose: () => void;
  onDone: (xp: number) => void;
}) {
  const [text, setText] = useState("");
  const [goalQuery, setGoalQuery] = useState("");
  const [minutes, setMinutes] = useState("");
  const [judging, setJudging] = useState(false);
  const [judged, setJudged] = useState<Judged | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!open) {
      setText("");
      setGoalQuery("");
      setMinutes("");
      setJudged(null);
      setError(null);
    }
  }, [open]);

  const goalId = goals.find((g) => g.path === goalQuery)?.id ?? null;

  async function judge(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setJudging(true);
    setError(null);
    try {
      const response = await fetch("/api/today/judge", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, mode, goalId, minutes: minutes ? Number(minutes) : null }),
      });
      const result = await readJson<Judged>(response);
      if (!response.ok || !result.title) {
        // Without the model it still goes on the list, plainly.
        setJudged({
          title: text.trim(),
          goalId,
          goalPath: goalId ? goalQuery : null,
          minutes: minutes ? Number(minutes) : 30,
          effects: goalId ? [{ goalId, minutes: minutes ? Number(minutes) : 30 }] : [],
          substeps: [],
          details: null,
          note: result.error ? `Could not judge it (${result.error}); added as written.` : null,
          goalPct: 0,
        });
      } else {
        setJudged(result as Judged);
      }
    } catch {
      setError("Could not reach the server.");
    } finally {
      setJudging(false);
    }
  }

  function save() {
    if (!judged) return;
    start(async () => {
      const result = await addTask({
        title: judged.title,
        details: judged.details,
        substeps: judged.substeps,
        goalId: judged.goalId,
        minutes: judged.minutes,
        effects: judged.effects.map((e) => ({ ...e, goalKey: undefined, fromValue: undefined })),
        done: mode === "log",
      });
      if (result.error) {
        setError(result.error);
        return;
      }
      onDone(result.xp ?? 0);
    });
  }

  return (
    <Modal open={open} onClose={onClose} title={mode === "log" ? "I did something" : "Add to today"}>
      <AnimatePresence mode="wait" initial={false}>
        {!judged ? (
          <motion.form
            key="ask"
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            onSubmit={judge}
            className="flex flex-col gap-4"
          >
            <label className="flex flex-col gap-1.5">
              <span className="label">{mode === "log" ? "What did you do?" : "What is it?"}</span>
              <input
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={EXAMPLES[mode]}
                className="h-11 rounded-box border border-border bg-bg px-3 text-body text-text outline-none placeholder:text-text-3 focus:border-text-2"
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="label">Goal (leave empty and 1826 decides)</span>
              <input
                list="goal-options"
                value={goalQuery}
                onChange={(e) => setGoalQuery(e.target.value)}
                placeholder="Search your goals"
                className="h-11 rounded-box border border-border bg-bg px-3 text-body text-text outline-none placeholder:text-text-3 focus:border-text-2"
              />
              <datalist id="goal-options">
                {goals.map((g) => (
                  <option key={g.id} value={g.path} />
                ))}
              </datalist>
            </label>
            <label className="flex w-40 flex-col gap-1.5">
              <span className="label">Minutes (optional)</span>
              <input
                inputMode="numeric"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value.replace(/[^\d]/g, ""))}
                className="num h-11 rounded-box border border-border bg-bg px-3 text-body text-text outline-none focus:border-text-2"
              />
            </label>
            {error ? <p className="text-sec text-c-danger">{error}</p> : null}
            <Button type="submit" variant="primary" size="lg" disabled={judging || !text.trim()}>
              {judging ? "Reading it…" : "Next"}
            </Button>
          </motion.form>
        ) : (
          <motion.div key="check" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="label">Title</span>
              <input
                value={judged.title}
                onChange={(e) => setJudged({ ...judged, title: e.target.value })}
                className="h-11 rounded-box border border-border bg-bg px-3 text-body text-text outline-none focus:border-text-2"
              />
            </label>
            <div className="rounded-box border border-border bg-surface-2 px-3 py-3 text-sec text-text-2">
              {judged.goalPath ? (
                <>
                  Counts toward <span className="text-text">{judged.goalPath}</span>
                  {judged.goalPct > 0 ? (
                    <>
                      , <span className="num text-c-ok">+{judged.goalPct < 0.1 ? judged.goalPct.toFixed(2) : judged.goalPct.toFixed(1)}%</span> of it
                    </>
                  ) : null}
                  .
                </>
              ) : (
                "Not tied to a goal."
              )}{" "}
              <span className="num">{judged.minutes} min</span>
              {judged.effects.filter((e) => e.counter).length > 0
                ? ` · Desk: ${judged.effects
                    .filter((e) => e.counter)
                    .map((e) => `+${e.amount} ${e.counter?.replace("_", " ")}`)
                    .join(", ")}`
                : ""}
              {judged.note ? <p className="mt-2 text-[12px] text-text-3">{judged.note}</p> : null}
            </div>
            {judged.substeps.length > 0 ? (
              <ol className="flex list-decimal flex-col gap-1 pl-5 text-sec text-text-2">
                {judged.substeps.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ol>
            ) : null}
            {error ? <p className="text-sec text-c-danger">{error}</p> : null}
            <div className="flex gap-2">
              <Button variant="primary" size="lg" className="flex-1 justify-center" onClick={save} disabled={pending || !judged.title.trim()}>
                {mode === "log" ? "Log it" : "Add to today"}
              </Button>
              <Button size="lg" onClick={() => setJudged(null)} disabled={pending}>
                Back
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Modal>
  );
}
