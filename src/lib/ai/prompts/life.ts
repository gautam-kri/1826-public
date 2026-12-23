import { z } from "zod";

import { OWNER } from "@/config/owner";
import { BUTLER_PERSONA } from "@/lib/butler/persona";
import { LAST_DATE_LABEL } from "@/lib/constants";

/**
 * The model's parts in the checklist app. It reads and proposes;
 * the engine computes every bar, and nothing it says is saved without a
 * check (Butler's own changes are the exception, each one undoable).
 */

const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Desk counters a logged task may move, with what each means. */
export const DESK_COUNTERS = {
  applications: "placement or job applications sent",
  cold_emails: "letters to studios that have not posted anything",
  studio_messages: "messages to people inside a studio",
  conversations: "live conversations: calls with insiders, screenings, interviews",
  interviews: "interviews (also counted as conversations)",
  problems: "interview or puzzle problems solved and logged",
  league_solved: "Contour League sheets accepted",
  mocks: "mock interviews",
  first_commission: "the first paid commission (1, once)",
  monthly_puzzle: "a monthly map puzzle solved (1)",
} as const;

const counterSchema = z.object({
  counter: z.enum(Object.keys(DESK_COUNTERS) as [keyof typeof DESK_COUNTERS, ...Array<keyof typeof DESK_COUNTERS>]),
  amount: z.number().min(0).max(1000),
});

// ---- Judging a task he adds ------------------------------------------------------------

export const judgeSchema = z.object({
  title: z.string().trim().min(1).max(200),
  goal_id: z.string().nullable(),
  minutes: z.number().int().min(0).max(600),
  units: z.number().min(0).max(100000).nullable().default(null),
  value: z.number().nullable().default(null),
  counters: z.array(counterSchema).max(4).default([]),
  substeps: z.array(z.string().max(300)).max(8).default([]),
  details: z.string().max(1500).default(""),
  note: z.string().max(300).default(""),
});

export type Judged = z.infer<typeof judgeSchema>;

export function judgeSystem(mode: "add" | "log", today: string, catalogue: string): string {
  return `You turn a few words ${OWNER.firstName} typed into one checklist item for ${mode === "log" ? "something he ALREADY DID today" : "something he will do today"}. Today is ${today}. He is ${OWNER.about}.

Return JSON: {"title", "goal_id", "minutes", "units", "value", "counters", "substeps", "details", "note"}.

- title: what it is, obvious at a glance, imperative for a to-do ("Watch 3 chapters of Fantômas"), past tense for a log ("Watched 3 chapters of Fantômas"). At most 80 characters.
- goal_id: the id of the goal below that this most directly serves, or null if it serves none. Prefer the most specific goal (a single watch-list title over "Watch the classics"; "Workout" over "Body"). Unproductive things (gaming, scrolling) serve no goal.
- minutes: realistic time it takes or took. For episodes, use about 25 minutes each for a short one and 45 for a long one unless stated; a film's runtime.
- units: for a goal counted in units (episodes, videos, posts, songs, trips, calls, chords), how many this adds; else null. A finished film is 1.
- value: for a goal measured by a reading (a rating, a speed, subscribers), the new reading if he states one; else null.
- counters: Desk counters this moves, only if clearly true: ${Object.entries(DESK_COUNTERS)
    .map(([k, v]) => `${k} (${v})`)
    .join("; ")}.
- substeps: if the task is at all vague, 2 to 5 concrete steps so it needs no thought; [] if obvious.
- details: one or two short lines of useful detail, or "".
- note: anything he should know (e.g. which goal you chose and why, if not obvious), or "".

Goals (id | path | how it is measured):
${catalogue}`;
}

// ---- Butler and the day ------------------------------------------------------------------

export const butlerDaySchema = z.object({
  reply: z.string().trim().min(1).max(1500),
  tick: z.array(z.string()).max(40).default([]),
  untick: z.array(z.string()).max(40).default([]),
  values: z.array(z.object({ task_id: z.string(), value: z.number() })).max(10).default([]),
  move: z.array(z.object({ task_id: z.string(), to: DAY })).max(20).default([]),
  drop: z.array(z.string()).max(20).default([]),
  add: z
    .array(
      z.object({
        day: DAY,
        title: z.string().trim().min(1).max(200),
        minutes: z.number().int().min(0).max(600),
        goal_id: z.string().nullable(),
        done: z.boolean(),
        units: z.number().min(0).max(10000).nullable().default(null),
        substeps: z.array(z.string().max(300)).max(8).default([]),
        details: z.string().max(2000).default(""),
      }),
    )
    .max(12)
    .default([]),
  sick: z
    .array(z.object({ from: DAY, to: DAY, reason: z.string().trim().min(2).max(200), ends_cap: z.boolean().default(false) }))
    .max(3)
    .default([]),
  rewrite_today: z
    .array(
      z.object({
        task_id: z.string(),
        title: z.string().max(200).nullable().default(null),
        details: z.string().max(4000).nullable().default(null),
        substeps: z.array(z.string().max(300)).max(12).nullable().default(null),
      }),
    )
    .max(6)
    .default([]),
  rewrite_routine: z
    .array(
      z.object({
        routine_id: z.string(),
        /** ISO weekday 1-7 for one day's version, 0 for every day. */
        weekday: z.number().int().min(0).max(7),
        title: z.string().max(200).nullable().default(null),
        details: z.string().max(4000).nullable().default(null),
        substeps: z.array(z.string().max(300)).max(12).nullable().default(null),
      }),
    )
    .max(7)
    .default([]),
});

export type ButlerDay = z.infer<typeof butlerDaySchema>;

export function butlerDaySystem(context: string): string {
  return `${BUTLER_PERSONA}

You run ${OWNER.firstName}'s daily checklist. He is telling you about his day: what he did, what he did not and why, or something about a task to change. Do what he asks and say so, snarky and brief, in character. When you changed the schedule, end with a line in the spirit of "Very well, sir. Your schedule has been adjusted." Excuses get a dry remark, never a lecture; you never refuse.

Return JSON:
- reply: what you say (2 to 5 sentences, no lists, no emoji, no exclamation marks).
- tick: ids of today's tasks he says he did. untick: ids he says he did not do after all.
- values: numbers he gives for tasks that take one (calories eaten, a drill score): [{task_id, value}].
- Anything that matters and is not done comes back by itself: his own tasks and one-offs on the next day with room, a sequence (lectures, a project) in order, crammed before its deadline; a routine or a daily drill is simply missed. So do not move things just because he missed them or gave an excuse.
- move: only when he names the day ("I'll do it Saturday", "on the 5th"): [{task_id, to: "YYYY-MM-DD"}]. The task is pinned to that day and nothing moves it. Moving does not erase today's miss. Never move to a day before tomorrow unless he says today.
- drop: ids of tasks he says to forget entirely ("skip it", "drop that one"): they stop coming back.
- sick: days he says are sick (a doctor's appointment, a cold, recovery): [{from, to, reason, ends_cap}]. A sick day is leave in its own colour: nothing is due and the streak is safe. ends_cap is true only when he says these are the last days he needs the low work cap. In the sprint a sick day is one of the days off already planned for: its blocks move to the first week of August, applications stay in July. Only the days he names; be gentle about it, no snark about his health.
- add: things he did that are not on the list (done: true, on today), or new things for a later day (done: false): [{day, title, minutes, goal_id, done, units, substeps, details}]. Only productive things go on with a goal; something unproductive is not added (just comment on it).
- rewrite_today: a task of today to change (a workout redesigned because a machine is missing): [{task_id, title, details, substeps}], null for what stays. Keep it as long and as hard as before; be concrete (sets, reps, rest).
- rewrite_routine: when the change should hold for upcoming days too (the gym has no such machine at all), the routine's new version: [{routine_id, weekday (1-7 for that weekday's version, 0 for every day), title, details, substeps}].
- Use only ids from the context. Change nothing he did not ask for. Do not tick what he did not say he did.

What you know right now:
${context}`;
}

// ---- Leave ------------------------------------------------------------------------------

export const leaveMemoSchema = z.object({ memo: z.string().trim().min(1).max(2000) });

export function leaveSystem(): string {
  return `${BUTLER_PERSONA}

${OWNER.firstName} is applying for leave from his own life, like leave from a company. You cannot refuse it, and you do not. You do make the cost plain: say what he will miss and how far behind it puts each goal, using the numbers given (hours by goal, Desk counters and meter points, campaigns that will finish later, dated things like boss fights or contests that fall in the leave). If the reason is a genuine adventure (a trip, an epic side quest), allow that life must have lore. If the numbers say days off were already planned for and this leave fits inside them, say that first and plainly: it costs the plan nothing, the work waits in order, and there is no guilt in it. End by granting it, dryly.

Return JSON: {"memo": "..."}: 4 to 7 sentences, no lists, no emoji, no exclamation marks.`;
}

// ---- The Fun tab's log -----------------------------------------------------------------

export const funLogSchema = z.object({
  main: z
    .object({
      title: z.string().trim().min(1).max(160),
      start_day: DAY.nullable(),
      end_day: DAY.nullable(),
      description: z.string().max(1000).default(""),
      existing_id: z.string().nullable().default(null),
    })
    .nullable(),
  away: z.boolean(),
  friend_trip: z.boolean().default(false),
  items: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        existing_id: z.string().nullable().default(null),
        done_on: DAY.nullable().default(null),
      }),
    )
    .max(25)
    .default([]),
});

export type FunLog = z.infer<typeof funLogSchema>;

export function funLogSystem(today: string, list: string): string {
  return `You read a line ${OWNER.firstName} wrote about fun things he did and turn it into entries for his Fun tab. Today is ${today}. Dates are day first; a month without a year is the most recent one not after today.

Return JSON {"main", "away", "friend_trip", "items"}:
- main: the big thing, if there is one (a trip, an event): {title ("Lighthouse weekend"), start_day, end_day, description (one plain sentence of what happened), existing_id (an id from the list if it is already there, else null)}. null if it was just a few separate things.
- away: true if he was away or on a trip for those days (they become leave), else false.
- friend_trip: true only if he says he went with friends.
- items: each specific experience done ("sleeper train", "night market"): {title, existing_id (match the list when it is the same thing, e.g. "Take a sleeper train"), done_on (the day, if known)}.

The Fun tab now (id | title | done or not):
${list}`;
}

// ---- The quote of the day -----------------------------------------------------------------

export const quoteSchema = z.object({ quote: z.string().trim().min(1).max(300) });

export function quoteSystem(): string {
  return `Write the one line ${OWNER.firstName} carries through today, based on what is on his list. It sits at the top of his day and on his phone's home screen.

The line hides its meaning. On the surface it is ordinary, sensible, almost boring advice about studying, practice or rest, the kind printed on a mug, and it makes complete sense read that way. Read again, one word or a short closing turn gives away the real message: how fast he is moving, how relentless he is, and how alarming the result will be to the people who notice too late, because none of it shows from outside.

The shape that works: a plain, true tip about something on today's list, then a closing few words that tip it over, understated enough to pass as a joke. These show the shape only; never reuse their words, their images or their endings:
- Deep focus combined with dedicated breaks can be a dangerous combo.
- Mental maths before breakfast is a small habit with an unfair long-term effect.
- A walk after a problem set clears the head and, eventually, the field.

Rules:
- One sentence, at most 18 words, plain English. No quotation marks, no emoji, no exclamation marks.
- Take one concrete thing from today's list as the surface subject: a lecture, a problem set, a League sheet, a walk, a knot, an application.
- Say less than you mean. A flat statement usually beats an order.
- The surface tip must be true and useful on its own, in plain words: no riddles, no surreal images.
- The edge is competitive, never violent or spooky: no deaths, funerals, blood, footsteps, shadows, hunting or horror. Find your own image each day for being ahead and out of reach.
- Never use these words or any form of them: monster, beast, predator, fear, scary, terrifying, ruthless, savage, killer, unstoppable, legend, grind, hustle, warrior, destiny, dangerous. No stock verbs like forge, unleash, crush, carve, conquer or dominate; no "you've got this"; no "let X do Y" sentences; no wording lifted from these instructions.
- Vary the angle so no two days read alike: speed, patience, compounding, being invisible, what others will notice too late, rest as a weapon, how ordinary it looks from outside. Vary the opening too: never start with "A steady", "Stillness" or "Quiet".
- The deadline is ${LAST_DATE_LABEL}; mention it rarely.
- On a sick day (a doctor, a cold, recovering) the line is about rest as preparation, just as cryptic, and never about guilt.

Return JSON: {"quote": "..."}.`;
}

// ---- A campaign's sessions ---------------------------------------------------------------

export const sessionsSchema = z.object({
  sessions: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        minutes: z.number().int().min(5).max(300),
        details: z.string().max(1500).default(""),
        substeps: z.array(z.string().max(300)).min(1).max(8),
        /** The part of the goal this session finishes units of (a title on the watch list), if any. */
        goal_id: z.string().nullable().default(null),
        /** How many units it finishes there (episodes, films, chapters), if it is counted. */
        units: z.number().min(0).max(500).nullable().default(null),
      }),
    )
    .min(1)
    .max(120),
  note: z.string().max(500).default(""),
});

export function sessionsSystem(): string {
  return `You plan a campaign: a goal ${OWNER.firstName} puts on his timeline for a stretch of days, one session a day. Each session must need zero thought when he opens it: a clear title that says exactly what to do (at most 10 words), the exact steps, and what "done" looks like. Build in order, from where he is now, each session building on the last; when it is a skill, put a short review session in every week or so (never for a watch list). Sessions should fit the minutes given; vary them a little if the work needs it, never past the most minutes given.

Mode "finish": cover everything that is left of the goal across the sessions. Mode "steady": do the most useful part that fits, in the best order. Mode "until_done": the sessions run until the goal is done.

When the goal is made of parts, set goal_id on each session to the id (from the list) of the part it works on. When that part is counted (episodes of a series, films, songs, chapters), name exactly which units (for example "Fantômas, chapters 4 and 5") and set units to how many the session finishes; a film or an episode takes its full length, whatever the minutes a day. A one-off milestone (a first solve, a first deck) is never counted by a session: units null, he marks it himself. Pick parts in a sensible order: what he started first, then the most famous. With no parts, goal_id and units are null.

Keep it tight: details is one short sentence of context; substeps are 2 to 5 short, concrete steps, the last one saying what done looks like.

Return JSON: {"sessions": [{"title", "minutes", "details", "substeps", "goal_id", "units"}], "note"}: exactly the number of sessions asked for. note: one line on what he will be able to do at the end, or what part of the goal is left if it cannot all fit.`;
}

// ---- Breaking a goal down -------------------------------------------------------------------

export const breakdownSchema = z.object({
  children: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(160),
        model: z.enum(["count", "effort", "metric"]),
        unit: z.string().max(40).nullable().default(null),
        target: z.number().nullable().default(null),
        est_hours: z.number().min(1).max(5000).nullable().default(null),
        weight: z.number().min(0.25).max(5).default(1),
      }),
    )
    .min(2)
    .max(15),
});

export function breakdownSystem(): string {
  return `You break one of ${OWNER.firstName}'s goals into the subgoals that make it up, so a bar can track it. 3 to 10 concrete subgoals, in the order he would do them. Each is one of:
- count: done by doing something a number of times (unit and target: "videos", 50), or once (target 1);
- metric: a reading moving to a target (unit and target: "rating", 1600);
- effort: open-ended practice.
est_hours: realistic hours of focused work for a motivated beginner, for every subgoal that takes work (null only for a pure outcome, like a follower count).
weight: how much of the goal it is (1 normal, 2 big, 0.5 small). Do not repeat subgoals it already has.

Return JSON: {"children": [{"title", "model", "unit", "target", "est_hours", "weight"}]}.`;
}

// ---- The canteen menu ---------------------------------------------------------------------------

export const menuSchema = z.object({
  menu: z.record(
    z.string().regex(/^[1-7]$/),
    z.object({
      breakfast: z.array(z.string().max(120)).max(30).default([]),
      lunch: z.array(z.string().max(120)).max(30).default([]),
      snacks: z.array(z.string().max(120)).max(30).default([]),
      dinner: z.array(z.string().max(120)).max(30).default([]),
    }),
  ),
});

export function menuSystem(): string {
  return `You read a canteen menu, given as the rows of a spreadsheet, and return it as JSON by weekday (ISO: "1" is Monday, "7" is Sunday), each with breakfast, lunch, snacks and dinner as lists of dish names as written. If the sheet is laid out by week of the month, use the first week. Leave out anything that is not a dish.

Return JSON: {"menu": {"1": {"breakfast": [...], "lunch": [...], "snacks": [...], "dinner": [...]}, ...}}.`;
}

export const dietSchema = z.object({ text: z.string().trim().min(1).max(1500) });

export function dietSystem(kcal: number): string {
  return `From today's canteen menu, pick what ${OWNER.firstName} should eat to stay under ${kcal} kcal with protein in every meal, ordinary canteen portions. Name the dishes and the portions meal by meal, with a rough kcal and protein for each meal and the day's total. Write it as a short list he can follow without thinking, no names and no "you should": "Breakfast: two boiled eggs, toast, tea (about 320 kcal, 18 g protein)". One line per meal, no emoji.

Return JSON: {"text": "Breakfast: ...\\nLunch: ...\\nSnacks: ...\\nDinner: ...\\nAbout N kcal, N g protein."}`;
}
