import "server-only";

import { DEMO_DAY, PHASES } from "@/config/owner";
import { START_DATE, TIMEZONE } from "@/lib/constants";
import type { Tables } from "@/lib/db/types";
import { addOwnTask, materializeDay, readTarget, tickTask, readEffects } from "@/lib/db/today";
import { clientOn } from "@/lib/demo/client";
import type { DemoDatabase } from "@/lib/demo/database";
import { DEMO_USER } from "@/lib/demo/user";
import { isoWeekday } from "@/lib/engine/classes";
import { addDays, localMidnight, type DayString } from "@/lib/engine/dates";
import { SEED_LEAVE } from "@/lib/life/seed";

/**
 * The demo's three weeks so far. Every day is laid out and ticked by the app's
 * own code (materializeDay, tickTask), so the levels, bars and carried-over
 * work on screen are worked out, not written down. Only how much got done each
 * day is decided here, and it is the same every time.
 */

/** How much of each day got done. 1 is a green day; the two red ones are the power cut the plan caught up from. */
const DONE: Record<DayString, number> = {
  "2025-06-28": 1,
  "2025-06-29": 1,
  "2025-06-30": 1,
  "2025-07-01": 0.3,
  "2025-07-02": 0.25,
  "2025-07-03": 1,
  "2025-07-04": 0.8,
  "2025-07-05": 1,
  "2025-07-06": 1,
  "2025-07-07": 0.7,
  "2025-07-08": 1,
  "2025-07-09": 0.65,
  "2025-07-10": 0.9,
  "2025-07-11": 0.5,
  "2025-07-12": 0.85,
  "2025-07-13": 1,
  "2025-07-14": 0.7,
  "2025-07-15": 1,
  "2025-07-16": 0.35,
  "2025-07-17": 0.9,
  "2025-07-18": 1,
  "2025-07-19": 0.8,
  "2025-07-20": 1,
  "2025-07-21": 0.75,
  "2025-07-22": 1,
  "2025-07-23": 0.8,
};

const SICK_DAY = "2025-07-11";

/** A number from 0 to 1 that depends only on the text: the same demo every time. */
function chance(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  // Mixed once more, or texts that differ only at the end come out nearly alike.
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** What he would have entered for a task that takes a number. */
function numberFor(task: Tables<"day_tasks">, day: DayString): number {
  const target = readTarget(task.target);
  const wobble = Math.floor(chance(`${day}:${task.ref}:n`) * 6);
  const week = Math.floor((Date.parse(day) - Date.parse(PHASES.gameStart)) / (7 * 86_400_000));
  if (target?.max !== undefined) return target.max - 40 - wobble * 25;
  if (target?.min !== undefined) return target.min + wobble;
  const counter = readEffects(task.effects).find((e) => e.counter)?.counter;
  if (counter === "drill_best") return 27 + week * 4 + wobble;
  if (counter === "league_rating") return 1040 + wobble * 10;
  if (counter === "league_solved") return 2 + (wobble % 2);
  return 4 + (wobble % 3);
}

const TIMETABLE = [
  { course: "CT 201", title: "Surveying", room: "Hall 2", weekday: 1, start_min: 540, end_min: 600 },
  { course: "CT 201", title: "Surveying", room: "Hall 2", weekday: 4, start_min: 540, end_min: 600 },
  { course: "CT 214", title: "Map printing", room: "Print room", weekday: 2, start_min: 660, end_min: 780 },
  { course: "HS 120", title: "A history of getting lost", room: "Attic", weekday: 5, start_min: 600, end_min: 690 },
];

const TALK: Array<{ role: "user" | "assistant"; content: string; proactive?: boolean; event?: string; daysAgo: number; at: number }> = [
  { role: "assistant", daysAgo: 1, at: 1340, proactive: true, event: "night", content: "That is the day, sir. Four fifths of it done and the streak intact, which I shall choose to call a triumph. Lights out." },
  { role: "assistant", daysAgo: 0, at: 510, proactive: true, event: "briefing", content: "Good morning, sir. Four hours of real work today: map studies, the League, and one hour of asking strangers for a job. The kettle has done its part." },
  { role: "user", daysAgo: 0, at: 520, content: "What did I leave unfinished yesterday?" },
  { role: "assistant", daysAgo: 0, at: 521, content: "It is at the top of today's list, sir, where you will find it difficult to avoid. This reply was written for the demo; with an API key I would have answered it myself." },
];

export async function tellStory(db: DemoDatabase): Promise<void> {
  const client = clientOn(async () => db, "authenticated");
  const user = DEMO_USER.id;
  const at = (day: DayString, minute: number) => new Date(localMidnight(day).getTime() + minute * 60_000).toISOString();

  // The first day's list also writes the starting goals, routines and Fun tab.
  await client.from("vacations").insert({ user_id: user, start_day: SICK_DAY, end_day: SICK_DAY, reason: "A summer cold", kind: "sick" });

  for (let day: DayString = PHASES.warmUpFirst; day <= DEMO_DAY; day = addDays(day, 1)) {
    await materializeDay(client, user, day);
    const { data } = await client.from("day_tasks").select("*").eq("user_id", user).eq("day", day).order("sort");
    const tasks = data ?? [];
    // Today is under way: the two things done on getting up.
    const ticked = day === DEMO_DAY ? tasks.filter((t) => t.source === "routine" && t.start_min !== null).slice(0, 2) : tasks.filter((t) => chance(`${day}:${t.source}:${t.title}`) < DONE[day]);
    for (const task of ticked) await tickTask(client, user, task.id, { done: true, ...(task.kind === "task" ? {} : { value: numberFor(task, day) }) });
  }
  // Ticked on their own days, at about the time each was planned for, and never later than now.
  await db.pg.exec(`
    update day_tasks set done_at = least(now(), (day + make_interval(mins => least(1430, coalesce(start_min + minutes, 1200)))) at time zone '${TIMEZONE}') where done_at is not null;
    update progress_events e set created_at = t.done_at from day_tasks t where t.id = e.task_id;
  `);

  await addOwnTask(client, user, DEMO_DAY, { title: "Return the borrowed theodolite", minutes: 20, details: "Added by hand. Tick it: the bars move, and it stays ticked until the dev server stops." });

  // Days from before the game have no list, only the colour he gave them.
  const marks = [];
  for (let day: DayString = START_DATE; day < PHASES.warmUpFirst; day = addDays(day, 1)) {
    if (day >= SEED_LEAVE.start && day <= SEED_LEAVE.end) continue; // on leave: already marked
    const c = chance(`before:${day}`);
    marks.push({ user_id: user, day, colour: c < 0.3 ? ("green" as const) : c < 0.8 ? ("blue" as const) : ("red" as const) });
  }
  await client.from("day_notes").upsert(marks, { onConflict: "user_id,day" });
  await client.from("day_notes").update({ quote: "A map gets better every time you walk the ground again." }).eq("user_id", user).eq("day", DEMO_DAY);

  const { data: bridges } = await client.from("fun_items").select("id, title").eq("user_id", user).like("key", "bridge.%").order("sort").limit(2);
  for (const [i, bridge] of (bridges ?? []).entries()) await client.from("fun_items").update({ done_on: addDays("2025-07-06", i * 7) }).eq("id", bridge.id);

  await client.from("classes").insert(TIMETABLE.map((c) => ({ user_id: user, ...c })));
  const attended = [];
  for (let day: DayString = "2025-07-07"; day < DEMO_DAY; day = addDays(day, 1)) {
    for (const c of TIMETABLE) if (c.weekday === isoWeekday(day)) attended.push({ user_id: user, course: c.course, day, start_min: c.start_min, attended: day !== SICK_DAY && chance(`${c.course}:${day}`) < 0.85 });
  }
  await client.from("attendance").insert(attended);

  await client.from("butler_messages").insert(
    TALK.map((m) => ({ user_id: user, role: m.role, content: m.content, channel: m.proactive ? ("push" as const) : ("app" as const), proactive: Boolean(m.proactive), event: m.event ?? null, created_at: at(addDays(DEMO_DAY, -m.daysAgo), m.at) })),
  );
  // Opened before the morning's messages were due? Then the conversation was a little earlier.
  await db.pg.exec(`
    with late as (select max(created_at) - (now() - interval '1 minute') as minutes from butler_messages)
    update butler_messages set created_at = created_at - late.minutes from late where late.minutes > interval '0';
  `);
  await client.from("butler_memories").insert([
    { user_id: user, kind: "instruction", content: "Never schedule anything during the Sunday call to Aunt Wilhelmina.", pinned: true },
    { user_id: user, kind: "person", content: "Ottoline is his survey partner.", pinned: false },
    { user_id: user, kind: "preference", content: "Prefers to draw before breakfast.", pinned: false },
  ]);
  await client.from("game_rewards").insert([
    { user_id: user, track: "desk", level: 2, reward: "A new set of pens" },
    { user_id: user, track: "desk", level: 3, reward: "Lunch at the harbour" },
  ]);
}
