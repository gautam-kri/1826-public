import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { GAME_START_LABEL } from "@/lib/constants";
import { loadGame } from "@/lib/db/game";
import { loadLife, type LifeState } from "@/lib/db/life";
import {
  carryState,
  leaveOn,
  loadPlanContext,
  materializeDay,
  planAhead,
  planTasks,
  rampStateFor,
  readEffects,
  readSessions,
  readStrings,
  readTarget,
} from "@/lib/db/today";
import type { Database } from "@/lib/db/types";
import { addDays, dayIndex, formatDayLabel, localMidnight, minutesOfDay, type DayString } from "@/lib/engine/dates";
import { chestXp, GAME_START, ghostAt, inPreseason } from "@/lib/engine/game";
import { inRamp, rampBudget, rampLine, rampWork } from "@/lib/engine/ramp";
import { ancestry, contribution, rootOf } from "@/lib/engine/goals";
import type { GoalOptionView, TodayData, TodayTask } from "@/lib/life/types";

type Db = SupabaseClient<Database>;

/** "Body · Workout": the goal's path, without the category. */
export function goalPath(life: LifeState, goalId: string): string {
  return ancestry(life.tree, goalId)
    .reverse()
    .map((n) => n.title)
    .join(" · ");
}

/** Every goal he could put a task toward, active ones first, watch-list titles last. */
export function goalOptions(life: LifeState): GoalOptionView[] {
  return life.rows
    .filter((r) => r.status !== "done")
    .map((r) => ({ id: r.id, path: goalPath(life, r.id), unit: r.unit, reserve: r.status === "reserve" }))
    .sort((a, b) => Number(a.reserve) - Number(b.reserve) || a.path.localeCompare(b.path))
    .map(({ id, path, unit }) => ({ id, path, unit }));
}

/** Everything the Today tab shows, the day laid out first if it is not yet. */
export async function loadToday(db: Db, userId: string, day: DayString, nowMs: number): Promise<TodayData> {
  await materializeDay(db, userId, day);

  const life = await loadLife(db, userId);
  const [tasksRes, notesRes, recentRes, settingsRes, game, ctx] = await Promise.all([
    db.from("day_tasks").select("*").eq("user_id", userId).eq("day", day).order("sort").order("start_min"),
    db.from("day_notes").select("quote, deferred, diet").eq("user_id", userId).eq("day", day).maybeSingle(),
    db
      .from("day_tasks")
      .select("day, minutes, done_at")
      .eq("user_id", userId)
      .gte("day", addDays(day, -7))
      .lt("day", day),
    db.from("settings").select("sound_on").eq("user_id", userId).maybeSingle(),
    loadGame(db, userId, day, life),
    loadPlanContext(db, userId, life),
  ]);

  // In the pre-season the list is one list across its days, each piece of work once.
  const preseason = inPreseason(day) ? game.preseason : null;
  const rows = preseason ? preseason.rows : (tasksRes.data ?? []);
  const tasks: TodayTask[] = rows.map((t) => {
    const effects = readEffects(t.effects);
    const done = Boolean(t.done_at);
    let goal: TodayTask["goal"] = null;
    if (t.goal_id && life.tree.byId.has(t.goal_id)) {
      const c = contribution(life.tree, life.inputs, life.progress, t.goal_id, effects, life.keyToId, done, t.value === null ? null : Number(t.value));
      const root = rootOf(life.tree, t.goal_id);
      goal = {
        path: goalPath(life, t.goal_id),
        rootTitle: root?.title ?? "",
        skill: t.skill,
        goalPct: c.goal * 100,
        rootPct: c.root * 100,
        rootProgress: root ? (life.progress.get(root.id) ?? 0) : 0,
      };
    }
    const target = readTarget(t.target);
    // The calorie task carries what to eat from today's canteen menu, when there is one.
    const diet = t.kind === "target" && target?.unit === "kcal" ? (notesRes.data?.diet ?? null) : null;
    return {
      id: t.id,
      source: t.source,
      title: t.title,
      details: diet ? `From today's canteen menu:
${diet}${t.details ? `

${t.details}` : ""}` : t.details,
      substeps: readStrings(t.substeps),
      startMin: t.start_min,
      minutes: t.minutes,
      xp: t.xp,
      kind: t.kind,
      target,
      value: t.value === null ? null : Number(t.value),
      done,
      crit: t.crit,
      goal,
      removable: !t.done_at && (t.source === "manual" || t.source === "butler" || Boolean(t.carried_from)),
      carriedFrom: t.carried_from,
    };
  });

  // The ghost: what share of the list you had ticked by this time, on recent days.
  const byDay = new Map<string, Array<{ minutes: number; doneMin: number | null }>>();
  for (const r of recentRes.data ?? []) {
    if (game.leaveDays.has(r.day)) continue;
    const list = byDay.get(r.day) ?? [];
    const doneDay = r.done_at ? new Date(r.done_at) : null;
    const sameDay = doneDay && doneDay.getTime() < localMidnight(addDays(r.day, 1)).getTime();
    list.push({ minutes: r.minutes, doneMin: doneDay && sameDay ? minutesOfDay(doneDay) : null });
    byDay.set(r.day, list);
  }
  const ghost = ghostAt(minutesOfDay(new Date(nowMs)), [...byDay.values()]);

  // Tomorrow, laid out but not saved: what is not done today comes with it.
  // In the warm-up, the game's first day instead, as if the list were done.
  const tomorrow = addDays(day, 1);
  const previewDay = preseason ? GAME_START : tomorrow;
  const [carryTomorrow, rampToday, rampTomorrow] = await Promise.all([carryState(db, userId, tomorrow, ctx), rampStateFor(db, userId, day), rampStateFor(db, userId, tomorrow)]);
  const ahead = planAhead(ctx, tomorrow, previewDay, carryTomorrow, rampTomorrow);
  const tomorrowPlan = ahead[ahead.length - 1].plan;

  const todayPlan = planTasks(day, ctx, { manual: [], dietRecent: [], minimumDay: false, tellPartner: false });
  // The reset's line counts what is done and what is on the list, not what an empty day would hold.
  const planLabel =
    inRamp(day) && !todayPlan.leaveReason
      ? rampLine(
          day,
          rampBudget(day, rampToday, (d) => leaveOn(d, ctx.leave) !== null),
          rampWork((tasksRes.data ?? []).filter((t) => t.source === "desk").map((t) => ({ goal: t.goal_id ? (life.tree.byId.get(t.goal_id)?.key ?? null) : null, minutes: t.minutes }))),
        )
      : todayPlan.label;
  const notes = notesRes.data;
  const deferred = Array.isArray(notes?.deferred)
    ? (notes.deferred as Array<{ title?: unknown; minutes?: unknown }>)
        .filter((d) => typeof d.title === "string")
        .map((d) => ({ title: d.title as string, minutes: typeof d.minutes === "number" ? d.minutes : 0 }))
    : [];

  return {
    day,
    dayIndex: dayIndex(day),
    dayLabel: formatDayLabel(day),
    planLabel,
    leaveReason: todayPlan.leaveReason,
    sick: todayPlan.sick,
    wakeMin: todayPlan.wakeMin,
    sleepMin: todayPlan.sleepMin,
    tasks,
    deferred,
    quote: notes?.quote ?? null,
    game: {
      rating: game.history.rating,
      liveRating: game.history.liveRating,
      tierName: game.liveTier.name,
      tierColour: game.liveTier.colour,
      placementLeft: game.history.placementLeft,
      streak: game.history.streak,
      level: game.level.level,
      levelInto: game.level.into,
      levelSpan: game.level.span,
      totalXp: game.totalXp,
      chest: chestXp(day),
    },
    ghost,
    soundOn: settingsRes.data?.sound_on ?? true,
    tomorrow: tomorrowPlan.tasks.map((t) => ({ title: t.title, startMin: t.startMin, minutes: t.minutes })),
    previewLabel: previewDay === tomorrow ? "tomorrow" : `${GAME_START_LABEL}, as planned now`,
    preseason: preseason ? { done: preseason.rows.filter((r) => r.done_at).length, total: preseason.rows.length } : null,
    goals: goalOptions(life),
    funTodo: life.fun.rows.filter((f) => !f.doneOn && !f.parentId).map((f) => ({ id: f.id, title: f.title })),
    campaigns: ctx.campaigns.map((c) => {
      const sessions = readSessions(c.sessions);
      return {
        id: c.id,
        title: c.title,
        goal: goalPath(life, c.goal_id),
        until: c.end_date,
        session: Math.min(c.next_index + 1, sessions.length),
        of: sessions.length,
      };
    }),
  };
}
