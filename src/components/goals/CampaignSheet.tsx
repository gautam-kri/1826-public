"use client";

import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { formatDay } from "@/lib/engine/dates";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { ParseLoader } from "@/components/ui/ParseLoader";
import { readJson } from "@/components/ui/retry";
import { cn } from "@/lib/cn";
import { LAST_DATE } from "@/lib/constants";
import type { GoalCardView } from "@/lib/db/goalsView";
import { CAMPAIGN_MAX_SESSIONS, campaignDays, fitCampaign } from "@/lib/engine/campaign";
import { addDays, formatHM, localDay } from "@/lib/engine/dates";

type Length = "7" | "14" | "30" | "date" | "done";
type Slot = "any" | "morning" | "afternoon" | "evening" | "night";

interface PlannedSession {
  day: string;
  title: string;
  minutes: number;
  details: string;
  substeps: string[];
  goalId: string | null;
  goalTitle: string | null;
  units: number | null;
}

const LENGTHS: Array<{ key: Length; label: string }> = [
  { key: "7", label: "7 days" },
  { key: "14", label: "14 days" },
  { key: "30", label: "30 days" },
  { key: "date", label: "Until a date" },
  { key: "done", label: "Until it is done" },
];
const MINUTES = [15, 30, 45, 60, 90, 120];
const SLOTS: Slot[] = ["any", "morning", "afternoon", "evening", "night"];
const WEEKDAYS = ["M", "T", "W", "T", "F", "S", "S"];

/** `105h` for long stretches, `5h 20m` for short ones. */
const hoursText = (min: number) => (min >= 600 ? `${Math.round(min / 60)}h` : formatHM(min));

function dayLabel(day: string): string {
  return formatDay(day, { weekday: "short", day: "numeric", month: "short" });
}

function Segmented<T extends string | number>({
  options,
  value,
  onChange,
  label,
}: {
  options: Array<{ key: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={String(o.key)}
          type="button"
          role="radio"
          aria-checked={value === o.key}
          onClick={() => onChange(o.key)}
          className={cn(
            "h-9 rounded-box border px-3 text-sec transition-colors",
            value === o.key ? "border-text-2 bg-surface-2 text-text" : "border-border text-text-3 hover:text-text-2",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * Putting a goal on the timeline: a stretch of days, minutes a day,
 * which days of the week; the fit is shown before anything is planned; the
 * model plans the sessions; he reads them and puts them on.
 */
export function CampaignSheet({ open, goal, onClose }: { open: boolean; goal: GoalCardView; onClose: () => void }) {
  const router = useRouter();
  const today = localDay();
  const [title, setTitle] = useState(goal.title);
  const [start, setStart] = useState(today);
  const [length, setLength] = useState<Length>("30");
  const [endPick, setEndPick] = useState(addDays(today, 29));
  const [minutes, setMinutes] = useState(30);
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5, 6, 7]);
  const [slot, setSlot] = useState<Slot>("any");
  const [note, setNote] = useState("");
  const [choice, setChoice] = useState<"finish" | "steady">("steady");
  const [step, setStep] = useState<"form" | "planning" | "review" | "saving" | "saved">("form");
  const [plan, setPlan] = useState<{ sessions: PlannedSession[]; note: string; totalSessions: number | null } | null>(null);
  const [openRow, setOpenRow] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setStep("form");
      setPlan(null);
      setError(null);
      setOpenRow(null);
    }
  }, [open]);

  const end = length === "done" ? null : length === "date" ? endPick : addDays(start, Number(length) - 1);
  const remaining = goal.remainingMin;
  const needed = remaining ? Math.ceil(remaining / minutes) : null;
  const days = useMemo(
    () => campaignDays(start, end, weekdays, length === "done" ? Math.max(1, Math.min(CAMPAIGN_MAX_SESSIONS, needed ?? CAMPAIGN_MAX_SESSIONS)) : CAMPAIGN_MAX_SESSIONS),
    [start, end, weekdays, length, needed],
  );
  const fit = fitCampaign(remaining, days.length, minutes);
  const windowLabel = length === "date" ? "these dates" : `${length} days`;
  const mode: "finish" | "steady" | "until_done" = length === "done" ? "until_done" : remaining === null ? "steady" : fit.fits ? "finish" : choice === "finish" && fit.finishMinutes ? "finish" : "steady";
  const sessionMinutes = mode === "finish" && !fit.fits && fit.finishMinutes ? fit.finishMinutes : minutes;
  const tooLong = length === "date" && end !== null && campaignDays(start, end, weekdays, CAMPAIGN_MAX_SESSIONS + 1).length > CAMPAIGN_MAX_SESSIONS;

  async function send(commit: boolean) {
    setError(null);
    setStep(commit ? "saving" : "planning");
    try {
      const response = await fetch("/api/goals/campaign", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          goalId: goal.id,
          title: title.trim() || goal.title,
          start,
          end,
          mode,
          minutes: sessionMinutes,
          weekdays,
          slot,
          note,
          commit,
          sessions: commit ? plan?.sessions : undefined,
          planNote: commit ? plan?.note : undefined,
        }),
      });
      const result = await readJson<{ sessions: PlannedSession[]; note: string; totalSessions: number | null; ok: boolean }>(response);
      if (!response.ok) {
        setError(result.error ?? "Could not do that.");
        setStep(commit ? "review" : "form");
        return;
      }
      if (commit) {
        setStep("saved");
        router.refresh();
      } else {
        setPlan({ sessions: result.sessions ?? [], note: result.note ?? "", totalSessions: result.totalSessions ?? null });
        setStep("review");
      }
    } catch {
      setError("Could not reach the server.");
      setStep(commit ? "review" : "form");
    }
  }

  const fitText = (() => {
    if (days.length === 0) return "None of those weekdays fall in that stretch.";
    if (length === "done") {
      if (needed === null) return `Nothing says how much is left, so ${days.length} sessions are planned now and the next round when they run out.`;
      return needed > days.length
        ? `About ${hoursText(remaining ?? 0)} left: ${needed} sessions of ${minutes} min. The first ${days.length} are planned now; plan the next round from here when they run out.`
        : `About ${hoursText(remaining ?? 0)} left: ${needed} ${needed === 1 ? "session" : "sessions"} of ${minutes} min, to ${dayLabel(days[days.length - 1])}.`;
    }
    if (remaining === null) return `Nothing says how much is left, so the plan does the most useful work that fits in ${days.length} sessions.`;
    if (fit.fits) return `About ${hoursText(remaining)} left. ${days.length} sessions of ${minutes} min cover it.`;
    return `About ${hoursText(remaining)} left: ${needed} sessions at ${minutes} min. ${windowLabel[0].toUpperCase()}${windowLabel.slice(1)} cover ${Math.round(fit.coverage * 100)}% of it.`;
  })();

  return (
    <Modal open={open} onClose={onClose} title="Put it on the timeline" className="sm:max-w-xl">
      <AnimatePresence mode="wait" initial={false}>
        {step === "saved" ? (
          <motion.div key="saved" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} className="flex flex-col items-start gap-3">
            <p className="num text-[22px] tracking-[0.15em] text-c-ok">ON THE TIMELINE</p>
            <p className="text-sec text-text-2">
              {plan?.sessions.length ?? 0} sessions of {goal.title}. The first is on {plan?.sessions[0] ? (plan.sessions[0].day === today ? "today's" : `${dayLabel(plan.sessions[0].day)}'s`) : "the first day's"} list.
            </p>
            <Button variant="primary" onClick={onClose}>
              Done
            </Button>
          </motion.div>
        ) : step === "planning" ? (
          <motion.div key="planning" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="py-4">
            <ParseLoader label={`Planning ${days.length} sessions`} />
          </motion.div>
        ) : (step === "review" || step === "saving") && plan ? (
          <motion.div key="review" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex flex-col gap-4">
            <div>
              <p className="text-body text-text">
                {plan.sessions.length} sessions · {dayLabel(plan.sessions[0]?.day ?? start)} to {dayLabel(plan.sessions[plan.sessions.length - 1]?.day ?? start)}
              </p>
              {plan.note ? <p className="mt-1 text-sec italic text-text-2">{plan.note}</p> : null}
            </div>
            <ol className="flex max-h-[46dvh] flex-col gap-1 overflow-y-auto pr-1">
              {plan.sessions.map((s, i) => (
                <motion.li key={s.day} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(0.6, 0.02 * i) }}>
                  <button
                    type="button"
                    onClick={() => setOpenRow(openRow === i ? null : i)}
                    aria-expanded={openRow === i}
                    className="flex w-full items-baseline gap-3 rounded-box px-2 py-1.5 text-left hover:bg-surface-2"
                  >
                    <span className="num w-20 shrink-0 text-[12px] text-text-3">{dayLabel(s.day)}</span>
                    <span className="w-0 flex-1 text-sec text-text">{s.title}</span>
                    <span className="num shrink-0 text-[12px] text-text-3">{s.minutes}m</span>
                  </button>
                  <AnimatePresence initial={false}>
                    {openRow === i ? (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        className="overflow-hidden pl-[92px] pr-2"
                      >
                        {s.details ? <p className="pb-1 text-[13px] text-text-2">{s.details}</p> : null}
                        <ul className="flex flex-col gap-0.5 pb-2">
                          {s.substeps.map((step, k) => (
                            <li key={k} className="text-[13px] text-text-3">
                              {k + 1}. {step}
                            </li>
                          ))}
                        </ul>
                        {s.goalTitle && s.units ? (
                          <p className="pb-2 text-[12px] text-text-3">
                            Counts {s.units} toward {s.goalTitle}
                          </p>
                        ) : null}
                      </motion.div>
                    ) : null}
                  </AnimatePresence>
                </motion.li>
              ))}
            </ol>
            {error ? <p className="text-sec text-c-danger">{error}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" size="lg" className="flex-1 justify-center" onClick={() => void send(true)} disabled={step === "saving"}>
                {step === "saving" ? "Putting it on…" : "Put it on the timeline"}
              </Button>
              <Button size="lg" onClick={() => void send(false)} disabled={step === "saving"}>
                Plan again
              </Button>
              <Button size="lg" onClick={() => setStep("form")} disabled={step === "saving"}>
                Change it
              </Button>
            </div>
          </motion.div>
        ) : (
          <motion.form
            key="form"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (days.length > 0 && !tooLong) void send(false);
            }}
            className="flex flex-col gap-5"
          >
            <label className="flex flex-col gap-1.5">
              <span className="label">Name</span>
              <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} className="h-11 rounded-box border border-border bg-bg px-3 text-body text-text" />
            </label>

            <div className="flex flex-col gap-1.5">
              <span className="label">How long</span>
              <Segmented label="How long" options={LENGTHS} value={length} onChange={setLength} />
            </div>

            <div className="flex gap-3">
              <label className="flex flex-1 flex-col gap-1.5">
                <span className="label">From</span>
                <input
                  type="date"
                  min={today}
                  max={LAST_DATE}
                  value={start}
                  onChange={(e) => {
                    const v = e.target.value || today;
                    setStart(v);
                    if (endPick < v) setEndPick(v);
                  }}
                  className="num h-11 rounded-box border border-border bg-bg px-3 text-body text-text"
                />
              </label>
              {length === "date" ? (
                <label className="flex flex-1 flex-col gap-1.5">
                  <span className="label">To</span>
                  <input type="date" min={start} max={LAST_DATE} value={endPick} onChange={(e) => setEndPick(e.target.value || start)} className="num h-11 rounded-box border border-border bg-bg px-3 text-body text-text" />
                </label>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="label">Minutes a day</span>
              <Segmented label="Minutes a day" options={MINUTES.map((m) => ({ key: m, label: m < 60 ? `${m}m` : formatHM(m) }))} value={minutes} onChange={setMinutes} />
            </div>

            <div className="flex flex-wrap gap-6">
              <div className="flex flex-col gap-1.5">
                <span className="label">Days</span>
                <div className="flex gap-1">
                  {WEEKDAYS.map((w, i) => {
                    const d = i + 1;
                    const on = weekdays.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={on}
                        aria-label={["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][i]}
                        onClick={() => setWeekdays(on ? weekdays.filter((x) => x !== d) : [...weekdays, d].sort((a, b) => a - b))}
                        className={cn("num h-9 w-9 rounded-box border text-sec", on ? "border-text-2 bg-surface-2 text-text" : "border-border text-text-3")}
                      >
                        {w}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="label">When</span>
                <Segmented label="When" options={SLOTS.map((s) => ({ key: s, label: s }))} value={slot} onChange={setSlot} />
              </div>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="label">Where you are with it (optional)</span>
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={600}
                placeholder="I know the open chords, nothing more"
                className="h-11 rounded-box border border-border bg-bg px-3 text-body text-text placeholder:text-text-3"
              />
            </label>

            <div className="rounded-box border border-border bg-surface-2 px-4 py-3">
              <p className="text-sec text-text-2">{tooLong ? `That is more than ${CAMPAIGN_MAX_SESSIONS} sessions. Plan a month at a time: pick an earlier end, or fewer days a week.` : fitText}</p>
              {!tooLong && length !== "done" && remaining !== null && !fit.fits && days.length > 0 ? (
                <div role="radiogroup" aria-label="What to do" className="mt-3 flex flex-col gap-2">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={choice === "finish" && fit.finishMinutes !== null}
                    disabled={fit.finishMinutes === null}
                    onClick={() => setChoice("finish")}
                    className={cn(
                      "rounded-box border px-3 py-2 text-left text-sec",
                      choice === "finish" && fit.finishMinutes !== null ? "border-text-2 text-text" : "border-border text-text-2",
                      fit.finishMinutes === null && "cursor-not-allowed opacity-50",
                    )}
                  >
                    Finish it in {windowLabel}
                    <span className="block text-[12px] text-text-3">
                      {fit.finishMinutes !== null ? `${formatHM(fit.finishMinutes)} a day` : "It would need more than 3 hours a day."}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={choice === "steady" || fit.finishMinutes === null}
                    onClick={() => setChoice("steady")}
                    className={cn("rounded-box border px-3 py-2 text-left text-sec", choice === "steady" || fit.finishMinutes === null ? "border-text-2 text-text" : "border-border text-text-2")}
                  >
                    Do what I can in {windowLabel}
                    <span className="block text-[12px] text-text-3">
                      {minutes} min a day, about {Math.round(fit.coverage * 100)}% of what is left
                    </span>
                  </button>
                </div>
              ) : null}
            </div>

            {error ? <p className="text-sec text-c-danger">{error}</p> : null}
            <Button type="submit" variant="primary" size="lg" disabled={days.length === 0 || tooLong}>
              Plan the sessions
            </Button>
          </motion.form>
        )}
      </AnimatePresence>
    </Modal>
  );
}
