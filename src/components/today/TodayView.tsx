"use client";

import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { LOCALE } from "@/config/owner";
import { GAME_START_LABEL, WARM_UP_LABEL } from "@/lib/constants";
import { removeTask, setSound, tick } from "@/app/today/actions";
import { AddSheet } from "@/components/today/AddSheet";
import { Burst, DEFAULT_COLOURS, type BurstHandle } from "@/components/today/Burst";
import { ButlerSheet } from "@/components/today/ButlerSheet";
import { Celebration, type Moment } from "@/components/today/Celebration";
import { LeaveSheet } from "@/components/today/LeaveSheet";
import { ScorePanel } from "@/components/today/ScorePanel";
import { setSoundEnabled, sfx } from "@/components/today/sfx";
import { TaskCard } from "@/components/today/TaskCard";
import { useConfirm } from "@/components/ui/Confirm";
import { useToast } from "@/components/ui/Toast";
import { formatClock } from "@/lib/engine/dates";
import { BLUE_AT, CHEST_AT, FULL_CLEAR_XP, isCrit, ratingDelta, tickedShare } from "@/lib/engine/game";
import { skillColour } from "@/lib/life/skills";
import type { TodayData, TodayTask } from "@/lib/life/types";

function completionOf(tasks: TodayTask[]): number {
  const total = tasks.reduce((s, t) => s + t.minutes, 0);
  if (tasks.length === 0) return 0;
  if (total === 0) return tasks.filter((t) => t.done).length / tasks.length;
  return tasks.filter((t) => t.done).reduce((s, t) => s + t.minutes, 0) / total;
}

/** The share of the list ticked, a routine counting half: the day's colour. */
function ratioOf(tasks: TodayTask[]): number {
  return tickedShare(tasks);
}

function xpOf(tasks: TodayTask[], chest: number): number {
  const base = tasks.filter((t) => t.done).reduce((s, t) => s + (t.crit ? t.xp * 2 : t.xp), 0);
  const p = completionOf(tasks);
  return base + (ratioOf(tasks) >= 1 && tasks.length > 0 ? FULL_CLEAR_XP : 0) + (p >= CHEST_AT ? chest : 0);
}

function meets(task: TodayTask, value: number): boolean {
  if (task.target?.max !== undefined && value > task.target.max) return false;
  if (task.target?.min !== undefined && value < task.target.min) return false;
  return true;
}

/**
 * The day's checklist: tick a box and it fills, the squares fly, the XP
 * rolls up; the chest opens at 85%, the day clears at 100%. Ticks show at once
 * and are saved behind; a failed save puts the box back.
 */
export function TodayView({ data }: { data: TodayData }) {
  const router = useRouter();
  const { toast } = useToast();
  const confirm = useConfirm();
  const burst = useRef<BurstHandle>(null);

  const [tasks, setTasks] = useState(data.tasks);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [floats, setFloats] = useState<Record<string, { key: number; text: string; crit: boolean }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [moments, setMoments] = useState<Moment[]>([]);
  const [sheet, setSheet] = useState<"add" | "log" | "butler" | "leave" | null>(null);
  const [askAbout, setAskAbout] = useState<TodayTask | null>(null);
  const [sound, setSoundState] = useState(data.soundOn);
  const [showTomorrow, setShowTomorrow] = useState(false);
  const gained = useRef(0);

  useEffect(() => setTasks(data.tasks), [data.tasks]);
  useEffect(() => setSoundEnabled(sound), [sound]);

  // The warm-up: one list, no clock, no XP.
  const preseason = data.preseason !== null;
  const completion = useMemo(() => completionOf(tasks), [tasks]);
  const ratio = useMemo(() => ratioOf(tasks), [tasks]);
  const xpToday = useMemo(() => xpOf(tasks, data.game.chest), [tasks, data.game.chest]);
  const placement = data.game.placementLeft > 0;
  const delta = data.leaveReason ? 0 : ratingDelta(data.game.rating, completion, placement);

  const serverXp = useMemo(() => xpOf(data.tasks, data.game.chest), [data.tasks, data.game.chest]);
  const levelInto = data.game.levelInto + (xpToday - serverXp);

  const refreshSoon = useRef<number | null>(null);
  const refresh = useCallback(() => {
    if (refreshSoon.current) window.clearTimeout(refreshSoon.current);
    refreshSoon.current = window.setTimeout(() => router.refresh(), 900);
  }, [router]);

  function celebrate(before: TodayTask[], after: TodayTask[]) {
    if (preseason) {
      // The warm-up's whole list: its days turn green.
      if (before.some((t) => !t.done) && after.length > 0 && after.every((t) => t.done)) {
        setMoments((m) => [...m, { kind: "preseason" }]);
        sfx.clear();
        burst.current?.rain(["#6FA88F", ...DEFAULT_COLOURS]);
      }
      return;
    }
    const p0 = completionOf(before);
    const p1 = completionOf(after);
    const r0 = ratioOf(before);
    const r1 = ratioOf(after);
    const queue: Moment[] = [];
    if (r0 < BLUE_AT && r1 >= BLUE_AT && r1 < 1) queue.push({ kind: "blue" });
    if (p0 < CHEST_AT && p1 >= CHEST_AT) {
      queue.push({ kind: "chest", xp: data.game.chest });
      sfx.chest();
    }
    if (r0 < 1 && r1 >= 1 && after.length > 0) {
      queue.push({ kind: "clear", xp: FULL_CLEAR_XP });
      sfx.clear();
      burst.current?.rain(["#E0C27A", ...DEFAULT_COLOURS]);
    }
    const xpBefore = xpOf(before, data.game.chest);
    const xpAfter = xpOf(after, data.game.chest);
    const intoBefore = data.game.levelInto + (xpBefore - serverXp);
    const intoAfter = data.game.levelInto + (xpAfter - serverXp);
    if (intoBefore < data.game.levelSpan && intoAfter >= data.game.levelSpan) {
      queue.push({ kind: "level", level: data.game.level + 1 });
      sfx.level();
    }
    if (queue.length > 0) setMoments((m) => [...m, ...queue]);
  }

  async function commit(task: TodayTask, done: boolean, value: number | null, rect: DOMRect | null) {
    const before = tasks;
    const crit = done && isCrit(task.id);
    const after = tasks.map((t) => (t.id === task.id ? { ...t, done, value: value ?? t.value, crit } : t));
    setTasks(after);
    setBusy(task.id);

    if (done) {
      const colour = getComputedStyle(document.documentElement)
        .getPropertyValue(skillColour(task.goal?.skill ?? (task.source === "desk" ? "desk" : null)).replace(/var\((--[^)]+)\)/, "$1"))
        .trim();
      if (rect) {
        burst.current?.burst(rect.left + rect.width / 2, rect.top + rect.height / 2, {
          colours: crit ? ["#E0C27A", "#FFF3C4", colour || "#6FA88F"] : [colour || "#6FA88F", ...DEFAULT_COLOURS],
          count: crit ? 54 : 26,
          power: crit ? 560 : 400,
        });
      }
      if (crit && !preseason) sfx.crit();
      else sfx.tick();
      if (!preseason) {
        gained.current += crit ? task.xp * 2 : task.xp;
        setFloats((f) => ({ ...f, [task.id]: { key: Date.now(), text: crit ? `CRIT +${task.xp * 2} XP` : `+${task.xp} XP`, crit } }));
      }
      celebrate(before, after);
    } else {
      sfx.untick();
    }

    const result = await tick({ id: task.id, done, value });
    setBusy(null);
    if (result.error) {
      setTasks(before);
      toast(result.error, "danger");
      return;
    }
    if (result.missed) {
      setTasks(before.map((t) => (t.id === task.id ? { ...t, done: false, value } : t)));
      sfx.miss();
      toast(
        task.target?.max !== undefined
          ? `Over the line by ${((value ?? 0) - task.target.max).toLocaleString(LOCALE)}. The next three days will be a little tighter.`
          : "Below the line. Saved, not ticked.",
        "danger",
      );
    }
    refresh();
  }

  async function remove(task: TodayTask) {
    const ok = await confirm({ title: "Remove this from today?", detail: task.title, confirmLabel: "Remove" });
    if (!ok) return;
    setTasks((ts) => ts.filter((t) => t.id !== task.id));
    const result = await removeTask(task.id);
    if (result.error) toast(result.error, "danger");
    refresh();
  }

  // In the pre-season nothing is on the clock: the whole list is the list.
  const allDay = preseason ? [] : tasks.filter((t) => t.startMin === null);
  const timed = preseason ? tasks : tasks.filter((t) => t.startMin !== null);
  const left = tasks.filter((t) => !t.done);

  return (
    <div>
      <Burst ref={burst} />
      <Celebration moment={moments[0] ?? null} onDone={() => setMoments((m) => m.slice(1))} />

      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <p className="text-sec text-text-2">{data.planLabel}</p>
        <button
          type="button"
          onClick={() => {
            const next = !sound;
            setSoundState(next);
            void setSound(next);
          }}
          className="text-[12px] text-text-3 hover:text-text-2"
        >
          Sound {sound ? "on" : "off"}
        </button>
      </div>

      {data.quote ? (
        <p className="mb-6 border-l-2 border-xp/60 pl-3 text-body italic text-text-2">{data.quote}</p>
      ) : null}

      {data.leaveReason && data.sick ? (
        <div className="mb-6 rounded-box border border-day-sick/50 bg-surface px-4 py-3">
          <p className="text-body text-day-sick">Sick: {data.leaveReason}</p>
          <p className="mt-1 text-sec text-text-3">A yellow square. Nothing is due, the streak is safe; rest is the work today.</p>
        </div>
      ) : data.leaveReason ? (
        <div className="mb-6 rounded-box border border-day-pink/50 bg-surface px-4 py-3">
          <p className="text-body text-day-pink">On leave: {data.leaveReason}</p>
          <p className="mt-1 text-sec text-text-3">A pink square. Nothing is due; anything you do still counts.</p>
        </div>
      ) : preseason ? (
        <PreseasonPanel done={tasks.filter((t) => t.done).length} total={tasks.length} />
      ) : (
        <ScorePanel
          completion={completion}
          ratio={ratio}
          xpToday={xpToday}
          rating={data.game.rating}
          ratingDelta={delta}
          tierName={data.game.tierName}
          tierColour={data.game.tierColour}
          placementLeft={data.game.placementLeft}
          streak={data.game.streak + (ratio >= BLUE_AT && ratioOf(data.tasks) < BLUE_AT ? 1 : 0) - (ratio < BLUE_AT && ratioOf(data.tasks) >= BLUE_AT ? 1 : 0)}
          ghost={data.ghost}
          level={data.game.level}
          levelInto={levelInto}
          levelSpan={data.game.levelSpan}
        />
      )}

      <div className="mb-6 grid grid-cols-2 gap-2 nav:grid-cols-4">
        <motion.button whileTap={{ scale: 0.96 }} type="button" onClick={() => setSheet("add")} className="h-12 rounded-box border border-text-2 text-body text-text hover:bg-surface">
          + Add
        </motion.button>
        <motion.button whileTap={{ scale: 0.96 }} type="button" onClick={() => setSheet("log")} className="h-12 rounded-box border border-border text-body text-text-2 hover:border-text-3 hover:text-text">
          I did something
        </motion.button>
        <motion.button whileTap={{ scale: 0.96 }} type="button" onClick={() => { setAskAbout(null); setSheet("butler"); }} className="h-12 rounded-box border border-border text-body text-text-2 hover:border-text-3 hover:text-text">
          Tell Butler
        </motion.button>
        <motion.button whileTap={{ scale: 0.96 }} type="button" onClick={() => setSheet("leave")} className="h-12 rounded-box border border-day-pink/50 text-body text-day-pink hover:border-day-pink">
          Apply for leave
        </motion.button>
      </div>

      <LayoutGroup>
        {allDay.length > 0 ? (
          <section className="mb-6">
            <p className="label mb-2">all day</p>
            <ul className="flex flex-col gap-2">
              <AnimatePresence initial={false}>
                {allDay.map((t) => (
                  <TaskCard
                    key={t.id}
                    task={t}
                    expanded={expanded === t.id}
                    onToggle={() => setExpanded((e) => (e === t.id ? null : t.id))}
                    onTick={(task, rect) => void commit(task, !task.done, null, rect)}
                    onValue={(task, value, rect) => void commit(task, meets(task, value), value, rect)}
                    onRemove={remove}
                    onAsk={(task) => {
                      setAskAbout(task);
                      setSheet("butler");
                    }}
                    busy={busy === t.id}
                    float={floats[t.id] ?? null}
                  />
                ))}
              </AnimatePresence>
            </ul>
          </section>
        ) : null}

        <section className="mb-6">
          <div className="mb-2 flex items-baseline justify-between">
            <p className="label">{preseason ? `before ${GAME_START_LABEL}` : "the list"}</p>
            <p className="num text-[12px] text-text-3">
              {left.length === 0 ? "all done" : `${left.length} left`}
              {preseason ? " · any order, any time" : ` · up at ${formatClock(data.wakeMin)}, lights out ${formatClock(data.sleepMin)}`}
            </p>
          </div>
          {tasks.length === 0 ? (
            <p className="rounded-box border border-border bg-surface px-4 py-6 text-sec text-text-3">
              Nothing on the list today. Add something, or enjoy it.
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              <AnimatePresence initial={false}>
                {timed.map((t) => (
                  <TaskCard
                    key={t.id}
                    task={t}
                    bare={preseason}
                    expanded={expanded === t.id}
                    onToggle={() => setExpanded((e) => (e === t.id ? null : t.id))}
                    onTick={(task, rect) => void commit(task, !task.done, null, rect)}
                    onValue={(task, value, rect) => void commit(task, meets(task, value), value, rect)}
                    onRemove={remove}
                    onAsk={(task) => {
                      setAskAbout(task);
                      setSheet("butler");
                    }}
                    busy={busy === t.id}
                    float={floats[t.id] ?? null}
                  />
                ))}
              </AnimatePresence>
            </ul>
          )}
          {data.deferred.length > 0 ? (
            <p className="mt-3 text-[12px] text-text-3">
              Did not fit today, so it is not on the list: {data.deferred.map((d) => d.title).join(", ")}.
            </p>
          ) : null}
        </section>
      </LayoutGroup>

      {data.campaigns.length > 0 ? (
        <section className="mb-6">
          <p className="label mb-2">on the timeline</p>
          <ul className="flex flex-col gap-1">
            {data.campaigns.map((c) => (
              <li key={c.id} className="text-sec text-text-2">
                {c.title} <span className="text-text-3">· {c.goal}</span>{" "}
                <span className="num text-text-3">
                  · session {c.session} of {c.of}
                  {c.until ? ` · until ${c.until.slice(8, 10)}/${c.until.slice(5, 7)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="mb-10">
        <button type="button" onClick={() => setShowTomorrow((s) => !s)} className="label hover:text-text-2" aria-expanded={showTomorrow}>
          {data.previewLabel} {showTomorrow ? "−" : "+"}
        </button>
        <AnimatePresence initial={false}>
          {showTomorrow ? (
            <motion.ul
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="mt-2 flex flex-col gap-1 overflow-hidden"
            >
              {data.tomorrow.map((t, i) => (
                <li key={i} className="flex gap-3 text-sec text-text-3">
                  <span className="num w-11 shrink-0">{t.startMin === null ? "all day" : formatClock(t.startMin)}</span>
                  <span className="text-text-2">{t.title}</span>
                </li>
              ))}
            </motion.ul>
          ) : null}
        </AnimatePresence>
      </section>

      <AddSheet
        open={sheet === "add" || sheet === "log"}
        mode={sheet === "log" ? "log" : "add"}
        goals={data.goals}
        onClose={() => setSheet(null)}
        onDone={(xp) => {
          setSheet(null);
          if (xp) {
            sfx.tick();
            burst.current?.burst(window.innerWidth / 2, window.innerHeight - 120);
            toast(preseason ? "Logged." : `Logged. +${xp} XP`);
          }
          router.refresh();
        }}
      />
      <ButlerSheet
        open={sheet === "butler"}
        about={askAbout}
        onClose={() => setSheet(null)}
        onChanged={() => router.refresh()}
      />
      <LeaveSheet open={sheet === "leave"} funTodo={data.funTodo} today={data.day} onClose={() => setSheet(null)} onTaken={() => router.refresh()} />
    </div>
  );
}

/**
 * The warm-up's score: how much of its list is ticked. Its days are blue whatever happens and turn
 * green once all of it is done; the game itself starts after it.
 */
function PreseasonPanel({ done, total }: { done: number; total: number }) {
  const all = total > 0 && done === total;
  const share = total === 0 ? 0 : done / total;
  return (
    <section className={`mb-6 rounded-box border bg-surface px-4 py-4 ${all ? "border-day-green/60" : "border-day-blue/50"}`} aria-label={`Before ${GAME_START_LABEL}`}>
      <p className="flex items-baseline gap-2">
        <span className="num text-[44px] leading-none text-text nav:text-[52px]">{done}</span>
        <span className="num text-[20px] text-text-3">of {total}</span>
      </p>
      <p className="mt-1 text-sec text-text-3">done before {GAME_START_LABEL}</p>
      <div className="relative mt-4 h-3 overflow-hidden rounded-box bg-surface-2">
        <motion.div
          className="absolute inset-y-0 left-0"
          initial={false}
          animate={{ width: `${share * 100}%`, background: all ? "var(--day-green)" : "var(--day-blue)" }}
          transition={{ type: "spring", stiffness: 120, damping: 20 }}
        />
      </div>
      <p className="mt-3 text-sec leading-relaxed text-text-2">
        {all
          ? `All done: ${WARM_UP_LABEL} are green on the grid.`
          : `No routine until ${GAME_START_LABEL}. ${WARM_UP_LABEL} count as blue days; finish this list and they turn green.`}{" "}
        XP, the rating and streaks start on {GAME_START_LABEL}.
      </p>
    </section>
  );
}
