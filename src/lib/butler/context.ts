import "server-only";

import type { createAdminClient } from "@/lib/db/admin";
import { loadGame } from "@/lib/db/game";
import { billboard } from "@/lib/db/goalsView";
import { loadLife } from "@/lib/db/life";
import { carryState, leaveOn, loadPlanContext, materializeDay, planAhead, rampStateFor, readSessions, readTarget } from "@/lib/db/today";
import { goalPath } from "@/lib/db/todayView";
import { attendanceSummary, classesOn, describeSlot, type ClassSlot } from "@/lib/engine/classes";
import { addDays, dayIndex, daysLeft, elapsedPercent, formatClock, formatLocal, localDay, minutesOfDay } from "@/lib/engine/dates";
import { completionOf, expectedScore, inPreseason, levelTitle, ratingDelta } from "@/lib/engine/game";
import { inRamp, rampBudget, rampLine, rampWork } from "@/lib/engine/ramp";
import { climbStart, formatCap, readWorkCap, workCapFor } from "@/lib/engine/workcap";
import { CODE, FLOOR } from "@/lib/lines";
import { now as clockNow } from "@/lib/clock";
import { LAST_DATE_LABEL, GAME_START_LABEL } from "@/lib/constants";
import { OWNER } from "@/config/owner";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * Everything Butler knows about its owner's life in 1826, as plain text for the
 * model. Read fresh for every reply and for the briefings,
 * with the service-role client, so every query names the owner. The day is a checklist: what is on it, what is ticked, what it is
 * worth, and the goals it moves.
 */

const pct = (x: number) => `${(x * 100).toFixed(x * 100 < 10 ? 1 : 0)}%`;

export async function buildContext(admin: Admin, userId: string, now = clockNow()): Promise<string> {
  const day = localDay(now);
  const nowMin = minutesOfDay(now);

  await materializeDay(admin, userId, day);
  const life = await loadLife(admin, userId);

  const [
    game,
    tasksRes,
    notesRes,
    campaignsRes,
    leaveRes,
    settingsRes,
    classesRes,
    attendanceRes,
    remindersRes,
  ] = await Promise.all([
    loadGame(admin, userId, day, life),
    admin.from("day_tasks").select("*").eq("user_id", userId).eq("day", day).order("sort").order("start_min"),
    admin.from("day_notes").select("quote, diet").eq("user_id", userId).eq("day", day).maybeSingle(),
    admin.from("campaigns").select("*").eq("user_id", userId).eq("status", "active"),
    admin.from("vacations").select("*").eq("user_id", userId).gte("end_day", addDays(day, -1)).order("start_day"),
    admin.from("settings").select("*").eq("user_id", userId).maybeSingle(),
    admin.from("classes").select("*").eq("user_id", userId),
    admin.from("attendance").select("course, attended").eq("user_id", userId),
    admin
      .from("scheduled_pushes")
      .select("fire_at, body, kind")
      .eq("user_id", userId)
      .is("sent_at", null)
      .is("cancelled_at", null)
      .eq("kind", "reminder")
      .order("fire_at")
      .limit(8),
  ]);

  const lines: string[] = [];
  const settings = settingsRes.data;

  // ---- now ------------------------------------------------------------------
  lines.push(
    `NOW: ${formatLocal(now, { weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}, his time. Day ${dayIndex(now)} of 1826; ${daysLeft(now)} days left; ${elapsedPercent(now, 3)}% of it gone. He wakes at ${formatClock(settings?.wake_min ?? 390)} and lights out is ${formatClock(settings?.sleep_min ?? 1350)}.`,
  );

  const leaveToday = (leaveRes.data ?? []).find((l) => l.start_day <= day && day <= l.end_day);
  if (leaveToday?.kind === "sick") {
    lines.push(`SICK TODAY: ${leaveToday.reason} (${leaveToday.start_day} to ${leaveToday.end_day}). The day is yellow: nothing is due, it neither counts nor breaks the streak. Be kind about it; rest is the job today.`);
  } else if (leaveToday) {
    lines.push(`ON LEAVE TODAY: ${leaveToday.reason} (${leaveToday.start_day} to ${leaveToday.end_day}). The day is pink: it neither counts nor breaks the streak.`);
  }
  const upcoming = (leaveRes.data ?? []).filter((l) => l.start_day > day).slice(0, 3);
  if (upcoming.length > 0) lines.push(`LEAVE AHEAD: ${upcoming.map((l) => `${l.kind === "sick" ? "sick: " : ""}${l.reason}, ${l.start_day} to ${l.end_day}`).join("; ")}.`);

  // ---- the work cap -----------------------------------------------------------
  const rule = readWorkCap(settings?.work_cap ?? null);
  if (rule && day >= rule.from) {
    const cap = workCapFor(day, rule, game.sickDays);
    const climb = climbStart(rule, game.sickDays);
    lines.push(
      `WORK CAP: Desk plan work (the blocks, drills, contests, applications, and his own career tasks; not routines, walks or hobbies) is held to ${cap === null ? "nothing today" : formatCap(cap)} a day. ${
        climb === null
          ? `It stays at ${formatCap(rule.minutes)} for now. When he tells you the last days he needs it that low, call sick_days for them with ends_cap set: the cap then climbs by ${rule.stepMinutes} minutes every ${rule.everyDays} days to ${formatCap(rule.rampTo)}, starting the day after the sick days.`
          : `The low cap ended on ${rule.until}; from ${climb} it climbs by ${rule.stepMinutes} minutes every ${rule.everyDays} days to ${formatCap(rule.rampTo)}.`
      } What does not fit waits: the sprint's blocks slide in order, so the plan's dates now run later than the plan says.`,
    );
  }

  // ---- the reset ----------------------------------------------------------------
  const planCtx = await loadPlanContext(admin, userId, life);
  if (inRamp(day)) {
    const budget = rampBudget(day, await rampStateFor(admin, userId, day), (d) => leaveOn(d, planCtx.leave) !== null);
    const work = rampWork((tasksRes.data ?? []).filter((t) => t.source === "desk").map((t) => ({ goal: t.goal_id ? (life.tree.byId.get(t.goal_id)?.key ?? null) : null, minutes: t.minutes })));
    lines.push(
      [
        `THE RESET. ${OWNER.firstName} chose a few hours of deep work every day over boom and bust, and put the placement first.`,
        `Today's line: ${rampLine(day, budget, work)}.`,
        "Before August: four hours a day, two of map studies (mental maths learnt rather than raced, the course, two survey problems aloud), one of the Contour League, one of placement applications (people who know his work are the best lead). He works seven of the ten days to the end of July: three are his, on whichever days he likes. Never press him to work on one of them.",
        "What he skips comes first the next day, in place of something else: the day stays at four hours. From 1 August five hours a day until the term's own week.",
        "When he says an interview is booked, congratulate him and offer to put preparation on the days before it.",
        `His Code: ${CODE.map((r, i) => `${i + 1}. ${r}`).join(" ")} The floor on his worst day: ${FLOOR} Hold him to the Code warmly and directly, never with generic advice. A slip is logged, not punished: never miss twice. No new plans before the review on 31 July.`,
      ].join(" "),
    );
  }

  // ---- the pre-season -------------------------------------------------------
  const preseason = inPreseason(day);
  if (preseason) {
    const list = game.preseason?.rows ?? [];
    const left = list.filter((t) => !t.done_at);
    lines.push(
      `THE WARM-UP: no routine and no clock; one short list of what to do before ${GAME_START_LABEL}, ${list.length - left.length} of ${list.length} done${left.length > 0 ? `; left: ${left.map((t) => t.title).join("; ")}` : ""}. These days are blue whatever happens and turn green once the whole list is ticked. The game (XP, rating, streaks, achievements) starts on ${GAME_START_LABEL}, when the full plan begins: the routines, the sprint's blocks and the workouts.`,
    );
  }

  // ---- today's list ---------------------------------------------------------
  const tasks = tasksRes.data ?? [];
  const totalMin = tasks.reduce((s, t) => s + Math.max(1, t.minutes), 0);
  const doneMin = tasks.filter((t) => t.done_at).reduce((s, t) => s + Math.max(1, t.minutes), 0);
  const completion = totalMin > 0 ? doneMin / totalMin : 0;
  if (notesRes.data?.quote) lines.push(`TODAY'S LINE TO EMBODY: ${notesRes.data.quote}`);
  if (tasks.length === 0) {
    lines.push("TODAY'S CHECKLIST: empty.");
  } else {
    lines.push(
      `TODAY'S CHECKLIST (${tasks.filter((t) => t.done_at).length} of ${tasks.length} ticked, ${pct(completion)} of its time done; ${preseason ? "the warm-up's list, no clock" : "half of it ticked is a blue day (a routine counts half a task), all of it a green one"}) [task id] time · title · minutes · done or not · goal:`,
    );
    for (const t of tasks) {
      const target = readTarget(t.target);
      const late = t.start_min !== null && !t.done_at && t.start_min + t.minutes < nowMin;
      lines.push(
        `- [task ${t.id}] ${t.start_min === null ? "any time" : formatClock(t.start_min)} · ${t.title} · ${t.minutes} min · ${t.done_at ? "DONE" : late ? "not done, its time has passed" : "not done"}${target ? ` · ${target.label}${target.max ? ` at most ${target.max}` : ""}${target.min ? ` at least ${target.min}` : ""}: ${t.value ?? "not entered"}` : ""}${t.goal_id && life.tree.byId.has(t.goal_id) ? ` · for ${goalPath(life, t.goal_id)}` : ""}${t.carried_from ? ` · carried over from ${t.carried_from}` : ""}`,
      );
    }
  }
  if (notesRes.data?.diet) lines.push(`TODAY'S DISHES FROM THE CANTEEN MENU: ${notesRes.data.diet.replace(/\n/g, " ")}`);

  // ---- the game -------------------------------------------------------------
  const h = game.history;
  const placement = h.placementLeft > 0;
  if (!game.started) lines.push(`RANK: the game starts on ${GAME_START_LABEL}; until then no XP, rating or streak.`);
  else lines.push(
    `RANK: level ${game.level.level} (${levelTitle(game.level.level).title}), ${game.level.span - game.level.into} XP to the next; rating ${h.rating} (${game.tier.name}), ${h.liveRating - h.rating >= 0 ? "+" : ""}${h.liveRating - h.rating} if today ended now; par at his rating is ${Math.round(expectedScore(h.rating) * 100)}% of the list; finishing today is worth ${ratingDelta(h.rating, 1, placement) >= 0 ? "+" : ""}${ratingDelta(h.rating, 1, placement)}, leaving it red ${ratingDelta(h.rating, 0, placement)}${placement ? `; placement, ${h.placementLeft} days left` : ""}. Streak: ${h.streak} blue days (longest ${h.longestStreak}). Blue days ${h.blueDays}, red ${h.redDays}, flawless ${h.sDays}. Desk rank: ${game.desk.name} (${game.deskXp} Desk XP${game.desk.next ? `, ${game.desk.next.xp - game.deskXp} to ${game.desk.next.name}` : ""}).${h.stopLoss ? " STOP-LOSS: two red days in a row, so today is a minimum day." : ""}`,
  );
  const lastDays = h.days.filter((d) => d.day < day).slice(-7);
  if (lastDays.length > 0) {
    lines.push(`LAST DAYS: ${lastDays.map((d) => `${d.day.slice(5)} ${d.colour === "leave" || d.colour === "sick" ? d.colour : `${d.grade} (${pct(d.completion)})`}`).join(", ")}.`);
  }

  // ---- goals ----------------------------------------------------------------
  const board = billboard(life, now.getTime());
  lines.push(`GOALS (the main ones are due before ${LAST_DATE_LABEL}; pace = where the bar should be by now) [goal id]:`);
  for (const section of ["main", "career", "vault"] as const) {
    for (const g of board[section]) {
      lines.push(
        `- [goal ${g.id}] ${section === "main" ? "Main" : section === "career" ? "Career" : "Vault"}: ${g.title} ${pct(g.progress)}${g.pace !== null ? ` (pace ${pct(g.pace)})` : ""}${g.measure ? `, ${g.measure}` : ""}. Parts: ${g.children
          .slice(0, 6)
          .map((c) => `${c.title} ${pct(c.progress)}`)
          .join("; ")}${g.childCount > 6 ? `; and ${g.childCount - 6} more` : ""}.`,
      );
    }
  }
  const campaigns = campaignsRes.data ?? [];
  if (campaigns.length > 0) {
    lines.push(
      `ON THE TIMELINE: ${campaigns
        .map((c) => `${c.title} (${life.tree.byId.get(c.goal_id)?.title ?? "a goal"}), session ${Math.min(c.next_index + 1, readSessions(c.sessions).length)} of ${readSessions(c.sessions).length}, ${c.minutes} min a day${c.end_date ? ` until ${c.end_date}` : " until done"}`)
        .join("; ")}.`,
    );
  }
  const funTodo = life.fun.rows.filter((r) => !r.parentId && !r.doneOn).map((r) => r.title);
  lines.push(`FUN TAB: ${pct(life.fun.completion)} maxed out, ${life.fun.done} things done${funTodo.length > 0 ? `; still to do: ${funTodo.slice(0, 8).join(", ")}` : ""}.`);

  // ---- tomorrow -------------------------------------------------------------
  // Tomorrow as it will be laid out (the cap, what is owed, the sick days), not the plan's page.
  const tomorrow = addDays(day, 1);
  const [carryTomorrow, rampTomorrow] = await Promise.all([carryState(admin, userId, tomorrow, planCtx), rampStateFor(admin, userId, tomorrow)]);
  const tomorrowPlan = planAhead(planCtx, tomorrow, tomorrow, carryTomorrow, rampTomorrow)[0]?.plan;
  const tomorrowWork = (tomorrowPlan?.tasks ?? []).filter((t) => t.source !== "routine");
  if (tomorrowPlan && tomorrowWork.length > 0) {
    lines.push(
      `TOMORROW (${tomorrowPlan.label}): ${tomorrowWork
        .slice(0, 10)
        .map((t) => `${t.startMin === null ? "" : `${formatClock(t.startMin)} `}${t.title} (${t.minutes} min)`)
        .join("; ")}.`,
    );
  } else if (tomorrowPlan?.leaveReason) {
    lines.push(`TOMORROW: ${tomorrowPlan.label}.`);
  }

  // ---- classes --------------------------------------------------------------
  const slots: ClassSlot[] = (classesRes.data ?? []).map((c) => ({
    id: c.id,
    course: c.course,
    title: c.title,
    room: c.room,
    weekday: c.weekday,
    startMin: c.start_min,
    endMin: c.end_min,
  }));
  if (slots.length > 0) {
    const todays = classesOn(slots, day);
    const tomorrows = classesOn(slots, addDays(day, 1));
    lines.push(
      `CLASSES TODAY: ${todays.length === 0 ? "none" : todays.map((s) => `${formatClock(s.startMin)}–${formatClock(s.endMin)} ${describeSlot(s)}`).join("; ")}. TOMORROW: ${tomorrows.length === 0 ? "none" : tomorrows.map((s) => `${formatClock(s.startMin)} ${s.course}`).join(", ")}.`,
    );
    const minPct = settings?.attendance_min_pct ?? 75;
    const courses = [...new Set(slots.map((s) => s.course))];
    const rows = attendanceRes.data ?? [];
    const summaries = courses
      .map((course) => {
        const mine = rows.filter((r) => r.course === course);
        return attendanceSummary(course, mine.filter((r) => r.attended).length, mine.length, minPct);
      })
      .filter((a) => a.held > 0);
    if (summaries.length > 0) {
      lines.push(
        `ATTENDANCE (line ${minPct}%): ${summaries
          .map((a) => `${a.course} ${a.attended}/${a.held}${a.percent !== null ? ` (${a.percent.toFixed(0)}%)` : ""}, ${a.mustAttend > 0 ? `must attend the next ${a.mustAttend}` : `can miss ${a.canMiss}`}`)
          .join("; ")}.`,
      );
    }
  }

  // ---- reminders ------------------------------------------------------------
  const reminders = remindersRes.data ?? [];
  if (reminders.length > 0) {
    lines.push(
      `REMINDERS YOU WILL GIVE: ${reminders.map((r) => `${formatLocal(new Date(r.fire_at), { weekday: "short", hour: "2-digit", minute: "2-digit" })} "${r.body}"`).join("; ")}.`,
    );
  }

  return lines.join("\n");
}

/** How much of a list is done, by time (a long task weighs more), for the briefings and the evening push. */
export function completionSoFar(tasks: Array<{ minutes: number; done_at: string | null }>): number {
  return completionOf({ day: "", minutes: tasks.reduce((s, t) => s + Math.max(1, t.minutes), 0), doneMinutes: tasks.filter((t) => t.done_at).reduce((s, t) => s + Math.max(1, t.minutes), 0), xp: 0, n: tasks.length, nDone: tasks.filter((t) => t.done_at).length, nRoutine: 0, nRoutineDone: 0, lastDoneAt: null, skills: {} }) ?? 0;
}
