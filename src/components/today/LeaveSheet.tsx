"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";

import { Orb } from "@/components/butler/Orb";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { readJson } from "@/components/ui/retry";
import { addDays, formatHM } from "@/lib/engine/dates";

interface Preview {
  impact: { minutes: number; xp: number; byGoal: Array<{ goal: string; minutes: number; tasks: number }>; notable: Array<{ day: string; title: string }> };
  meters: Array<{ meter: string; points: number }>;
  slips: Array<{ campaign: string; days: number }>;
  memo: string;
  days: number;
}

/**
 * Applying for leave: dates and a reason, from the Fun tab or his own;
 * Butler says what it costs; it is always granted. The days turn pink.
 */
export function LeaveSheet({
  open,
  funTodo,
  today,
  onClose,
  onTaken,
  initialReason,
}: {
  open: boolean;
  funTodo: Array<{ id: string; title: string }>;
  today: string;
  onClose: () => void;
  onTaken: () => void;
  /** A Fun item to take the leave for, picked already. */
  initialReason?: string;
}) {
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(addDays(today, 2));
  const [reasonPick, setReasonPick] = useState<string>("custom");
  const [custom, setCustom] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [taken, setTaken] = useState(false);

  useEffect(() => {
    if (!open) {
      setPreview(null);
      setError(null);
      setTaken(false);
    } else if (initialReason) {
      setReasonPick(initialReason);
    }
  }, [open, initialReason]);

  const fun = funTodo.find((f) => f.id === reasonPick);
  const reason = fun ? fun.title : custom.trim();

  async function send(commit: boolean) {
    if (!reason) {
      setError("Give a reason.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/today/leave", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ start, end, reason, funItemId: fun?.id ?? null, commit, memo: preview?.memo ?? null }),
      });
      const result = await readJson<Preview & { ok?: boolean }>(response);
      if (!response.ok) {
        setError(result.error ?? "Could not do that.");
        return;
      }
      if (commit) {
        setTaken(true);
        onTaken();
      } else {
        setPreview(result as Preview);
      }
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Apply for leave">
      <AnimatePresence mode="wait" initial={false}>
        {taken ? (
          <motion.div key="taken" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="flex flex-col items-start gap-3">
            <p className="num text-[22px] tracking-[0.15em] text-day-pink">LEAVE GRANTED</p>
            <p className="text-sec text-text-2">
              {start === end ? "The day turns pink." : `${preview?.days ?? ""} days turn pink.`} Enjoy the lore.
            </p>
            <Button variant="primary" onClick={onClose}>
              Done
            </Button>
          </motion.div>
        ) : !preview ? (
          <motion.form
            key="form"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onSubmit={(e) => {
              e.preventDefault();
              void send(false);
            }}
            className="flex flex-col gap-4"
          >
            <div className="flex gap-3">
              <label className="flex flex-1 flex-col gap-1.5">
                <span className="label">From</span>
                <input type="date" min={today} value={start} onChange={(e) => { setStart(e.target.value); if (e.target.value > end) setEnd(e.target.value); }} className="num h-11 rounded-box border border-border bg-bg px-3 text-body text-text" />
              </label>
              <label className="flex flex-1 flex-col gap-1.5">
                <span className="label">To</span>
                <input type="date" min={start} value={end} onChange={(e) => setEnd(e.target.value)} className="num h-11 rounded-box border border-border bg-bg px-3 text-body text-text" />
              </label>
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="label">Reason</span>
              <select value={reasonPick} onChange={(e) => setReasonPick(e.target.value)} className="h-11 rounded-box border border-border bg-bg px-3 text-body text-text">
                {funTodo.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.title} (from the Fun tab)
                  </option>
                ))}
                <option value="custom">Something else…</option>
              </select>
            </label>
            {reasonPick === "custom" ? (
              <label className="flex flex-col gap-1.5">
                <span className="label">What is it? It goes on the Fun tab too.</span>
                <input value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="A week by the sea" className="h-11 rounded-box border border-border bg-bg px-3 text-body text-text placeholder:text-text-3" />
              </label>
            ) : null}
            {error ? <p className="text-sec text-c-danger">{error}</p> : null}
            <Button type="submit" variant="primary" size="lg" disabled={loading}>
              {loading ? "Butler is adding it up…" : "See what it costs"}
            </Button>
          </motion.form>
        ) : (
          <motion.div key="memo" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <Orb state="speaking" size={48} />
              <p className="text-body leading-relaxed text-text">{preview.memo}</p>
            </div>
            <div className="rounded-box border border-border bg-surface-2 px-4 py-3 text-sec text-text-2">
              <p className="label mb-2">what it costs</p>
              <p>
                <span className="num text-text">{formatHM(preview.impact.minutes)}</span> of work, <span className="num text-xp">{preview.impact.xp} XP</span>
              </p>
              {preview.impact.byGoal.slice(0, 6).map((g) => (
                <p key={g.goal}>
                  {g.goal}: <span className="num">{formatHM(g.minutes)}</span>
                </p>
              ))}
              {preview.meters.map((m) => (
                <p key={m.meter}>
                  {m.meter}: <span className="num text-c-danger">−{m.points}</span> points not earned
                </p>
              ))}
              {preview.slips.map((s) => (
                <p key={s.campaign}>
                  {s.campaign}: finishes <span className="num">{s.days}</span> {s.days === 1 ? "day" : "days"} later
                </p>
              ))}
              {preview.impact.notable.map((n) => (
                <p key={n.day + n.title} className="text-c-warn">
                  Missed: {n.title} ({n.day.slice(8, 10)}/{n.day.slice(5, 7)})
                </p>
              ))}
            </div>
            {error ? <p className="text-sec text-c-danger">{error}</p> : null}
            <div className="flex gap-2">
              <Button variant="primary" size="lg" className="flex-1 justify-center" onClick={() => void send(true)} disabled={loading}>
                Take the leave
              </Button>
              <Button size="lg" onClick={() => setPreview(null)} disabled={loading}>
                Change it
              </Button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </Modal>
  );
}
