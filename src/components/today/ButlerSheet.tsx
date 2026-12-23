"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";

import { Orb } from "@/components/butler/Orb";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { readJson } from "@/components/ui/retry";
import { Textarea } from "@/components/ui/Textarea";
import type { TodayTask } from "@/lib/life/types";

interface Answer {
  reply: string;
  changes: string[];
  undo: unknown[];
}

/**
 * Telling Butler about the day: excuses, what was done instead, what to
 * move, a workout to redesign. He answers, snarky, and the list changes.
 */
export function ButlerSheet({
  open,
  about,
  onClose,
  onChanged,
}: {
  open: boolean;
  about: TodayTask | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [text, setText] = useState("");
  const [thinking, setThinking] = useState(false);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [undone, setUndone] = useState(false);

  useEffect(() => {
    if (!open) {
      setText("");
      setAnswer(null);
      setError(null);
      setUndone(false);
    }
  }, [open]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim() || thinking) return;
    setThinking(true);
    setError(null);
    try {
      const response = await fetch("/api/today/butler", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, taskId: about?.id ?? null }),
      });
      const result = await readJson<Answer>(response);
      if (!response.ok || !result.reply) {
        setError(result.error ?? "Butler did not answer.");
        return;
      }
      setAnswer(result as Answer);
      onChanged();
    } catch {
      setError("Could not reach Butler.");
    } finally {
      setThinking(false);
    }
  }

  async function undo() {
    if (!answer) return;
    await fetch("/api/today/butler", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ undo: answer.undo }),
    });
    setUndone(true);
    onChanged();
  }

  const placeholder = about
    ? `About “${about.title}”: e.g. “the cable machine is always taken, redesign it” or “I'll do this tomorrow”`
    : "e.g. “Skipped block C, helped a friend move. Did 2 hours of ukulele instead. Move the applications to tomorrow.”";

  return (
    <Modal open={open} onClose={onClose} title="Tell Butler">
      <div className="mb-4 flex items-center gap-3">
        <Orb state={thinking ? "thinking" : answer ? "speaking" : "idle"} size={56} />
        <p className="text-sec text-text-2">
          {about ? "Change this task, or move it." : "What happened today? Excuses welcome. He will adjust the schedule."}
        </p>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {!answer ? (
          <motion.form key="ask" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onSubmit={send} className="flex flex-col gap-3">
            <Textarea autoFocus rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} />
            {error ? <p className="text-sec text-c-danger">{error}</p> : null}
            <Button type="submit" variant="primary" size="lg" disabled={thinking || !text.trim()}>
              {thinking ? "Butler is considering it…" : "Tell him"}
            </Button>
          </motion.form>
        ) : (
          <motion.div key="answer" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-4">
            <p className="rounded-box border border-border bg-surface-2 px-4 py-3 text-body leading-relaxed text-text">{answer.reply}</p>
            {answer.changes.length > 0 ? (
              <ul className="flex flex-col gap-1">
                {answer.changes.map((c, i) => (
                  <motion.li
                    key={i}
                    initial={{ opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.05 * i }}
                    className={`text-sec ${undone ? "text-text-3 line-through" : "text-text-2"}`}
                  >
                    {c}
                  </motion.li>
                ))}
              </ul>
            ) : null}
            <div className="flex gap-2">
              <Button variant="primary" onClick={onClose}>
                Done
              </Button>
              {answer.changes.length > 0 && !undone ? <Button onClick={() => void undo()}>Undo all of it</Button> : null}
              <Button
                onClick={() => {
                  setAnswer(null);
                  setText("");
                  setUndone(false);
                }}
              >
                Say more
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Modal>
  );
}
