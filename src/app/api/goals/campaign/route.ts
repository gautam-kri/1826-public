import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

import { z } from "zod";

import { LAST_DATE_LABEL } from "@/lib/constants";
import { nowMs as clockMs } from "@/lib/clock";
import { AiError, callJson } from "@/lib/ai/gemini";
import { sessionsSchema, sessionsSystem } from "@/lib/ai/prompts/life";
import { LAST_DATE } from "@/lib/constants";
import { goalCard } from "@/lib/db/goalsView";
import { loadLife, type LifeState } from "@/lib/db/life";
import { createClient } from "@/lib/db/server";
import { bumpPlan } from "@/lib/db/today";
import { goalPath } from "@/lib/db/todayView";
import type { Json } from "@/lib/db/types";
import { CAMPAIGN_MAX_MINUTES, CAMPAIGN_MAX_SESSIONS, CAMPAIGN_MIN_MINUTES, campaignDays } from "@/lib/engine/campaign";
import { formatDayLabel, inWindow, localDay } from "@/lib/engine/dates";
import { remainingMinutes, unitMinutes, type Effect, type GoalNode } from "@/lib/engine/goals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const WEEKDAY_NAMES = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const sessionSchema = z.object({
  title: z.string().trim().min(1).max(160),
  minutes: z.number().int().min(5).max(CAMPAIGN_MAX_MINUTES),
  details: z.string().max(1500).default(""),
  substeps: z.array(z.string().trim().min(1).max(300)).min(1).max(8),
  goalId: z.uuid().nullable().default(null),
  units: z.number().min(0).max(500).nullable().default(null),
});

const requestSchema = z.object({
  goalId: z.uuid(),
  title: z.string().trim().min(1, "Give it a name.").max(160),
  start: z.iso.date(),
  /** Null: until the goal is done. */
  end: z.iso.date().nullable(),
  mode: z.enum(["finish", "steady", "until_done"]),
  minutes: z.number().int().min(CAMPAIGN_MIN_MINUTES).max(CAMPAIGN_MAX_MINUTES),
  weekdays: z.array(z.number().int().min(1).max(7)).min(1, "Pick at least one day of the week.").max(7),
  slot: z.enum(["any", "morning", "midday", "afternoon", "evening", "night"]),
  /** His words on where he is with it. */
  note: z.string().trim().max(600).default(""),
  commit: z.boolean(),
  sessions: z.array(sessionSchema).min(1).max(CAMPAIGN_MAX_SESSIONS).optional(),
  planNote: z.string().max(500).optional(),
});

/** The goal and everything under it. */
function subtreeOf(life: LifeState, id: string): Set<string> {
  const out = new Set<string>([id]);
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const k of life.tree.children.get(cur) ?? []) {
      out.add(k.id);
      stack.push(k.id);
    }
  }
  return out;
}

const aboutTime = (min: number) => (min < 120 ? `${Math.round(min)} min` : `${Math.round(min / 60)} h`);

/** What the model needs to know about the goal: what it is, where he is, what it is made of. */
function goalBrief(life: LifeState, goalId: string, recent: Array<{ day: string; title: string }>): string {
  const node = life.tree.byId.get(goalId)!;
  const card = goalCard(life, node, 1, clockMs());
  const remaining = remainingMinutes(life.tree, life.inputs, life.progress, goalId);
  const lines = [
    `Goal: ${goalPath(life, goalId)} (id ${goalId})`,
    card.tagline ? `What it is for: ${card.tagline}` : "",
    card.description ? `About it: ${card.description}` : "",
    `Measured as: ${card.measure || node.model}. Now ${(card.progress * 100).toFixed(1)}% done.`,
    remaining !== null ? `Work left: about ${Math.round(remaining / 6) / 10} hours.` : "",
  ].filter(Boolean);
  const open = (life.tree.children.get(goalId) ?? []).filter((k) => !k.doneAt && k.status !== "done" && (life.progress.get(k.id) ?? 0) < 1);
  // Started parts first, then the rest in their order; a long list (the watch list) is cut short.
  const parts = [...open.filter((k) => (life.progress.get(k.id) ?? 0) > 0), ...open.filter((k) => (life.progress.get(k.id) ?? 0) === 0)];
  if (parts.length > 0) {
    lines.push("", `Parts not done yet (id · title · how far)${parts.length > 150 ? `, the first 150 of ${parts.length}` : ""}:`);
    for (const k of parts.slice(0, 150)) {
      const kc = goalCard(life, k, 0, clockMs());
      const year = typeof k.meta.year === "number" ? ` (${k.meta.year})` : "";
      const per = unitMinutes(k);
      const time = per ? ` · about ${aboutTime(per)}${(k.targetValue ?? 0) > 1 ? ` per ${(k.unit ?? "unit").replace(/s$/, "")}` : ""}` : "";
      lines.push(`- ${k.id} · ${k.title}${year} · ${kc.measure || `${Math.round(kc.progress * 100)}%`}${time}`);
    }
  }
  if (recent.length > 0) {
    lines.push("", "Done for it lately, newest first:");
    for (const r of recent) lines.push(`- ${r.day}: ${r.title}`);
  }
  return lines.join("\n");
}

/**
 * Putting a goal on the timeline: a session a day for a stretch, planned
 * by the model, reviewed by him, then laid into each day's checklist.
 * `commit: false` plans and returns the sessions; `commit: true` saves the
 * sessions he saw, checked again here.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: z.prettifyError(parsed.error) }, { status: 400 });
  const input = parsed.data;

  const today = localDay();
  if (input.start < today || !inWindow(input.start)) return NextResponse.json({ error: `Start today or later, before ${LAST_DATE_LABEL}.` }, { status: 400 });
  if (input.mode === "until_done" ? input.end !== null : input.end === null || input.end < input.start || input.end > LAST_DATE) {
    return NextResponse.json({ error: `Pick an end on or after the start, before ${LAST_DATE_LABEL}.` }, { status: 400 });
  }

  const life = await loadLife(supabase, user.id);
  const node = life.tree.byId.get(input.goalId);
  if (!node) return NextResponse.json({ error: "That goal is gone." }, { status: 404 });
  if (node.doneAt || node.status === "done") return NextResponse.json({ error: "That goal is already done." }, { status: 400 });
  const subtree = subtreeOf(life, input.goalId);

  const remaining = remainingMinutes(life.tree, life.inputs, life.progress, input.goalId);
  const wanted = input.mode === "until_done" ? (remaining ? Math.ceil(remaining / input.minutes) : CAMPAIGN_MAX_SESSIONS) : CAMPAIGN_MAX_SESSIONS;
  const days = campaignDays(input.start, input.end, [...new Set(input.weekdays)].sort((a, b) => a - b), Math.max(1, Math.min(CAMPAIGN_MAX_SESSIONS, wanted)));
  if (days.length === 0) return NextResponse.json({ error: "None of those weekdays fall in that stretch." }, { status: 400 });

  // ---- Saving what he saw ----
  if (input.commit) {
    if (!input.sessions) return NextResponse.json({ error: "Plan the sessions first." }, { status: 400 });
    const sessions = input.sessions.slice(0, days.length).map((s) => {
      const part = s.goalId && s.goalId !== input.goalId && subtree.has(s.goalId) ? s.goalId : null;
      // The time goes to the part it works on, with the units it finishes; else to the goal itself.
      const effects: Effect[] = part
        ? [{ goalId: part, minutes: s.minutes, ...(s.units ? { units: s.units } : {}) }]
        : node.model === "count" && s.units
          ? [{ goalId: input.goalId, units: s.units }]
          : [];
      return { title: s.title, minutes: s.minutes, details: s.details, substeps: s.substeps, effects };
    });
    const lastDay = days[Math.min(days.length, sessions.length) - 1];
    const { data: saved, error } = await supabase
      .from("campaigns")
      .insert({
        user_id: user.id,
        goal_id: input.goalId,
        title: input.title,
        start_date: input.start,
        end_date: input.mode === "until_done" ? null : lastDay,
        mode: input.mode,
        minutes: input.minutes,
        weekdays: [...new Set(input.weekdays)].sort((a, b) => a - b),
        slot: input.slot,
        sessions: sessions as unknown as Json,
        note: input.planNote ?? null,
      })
      .select("id")
      .single();
    if (error || !saved) return NextResponse.json({ error: "Could not save it. Try again." }, { status: 500 });
    if (node.status === "reserve") await supabase.from("life_goals").update({ status: "active" }).eq("user_id", user.id).eq("id", input.goalId);
    await bumpPlan(supabase, user.id);
    revalidatePath("/today");
    revalidatePath("/now");
    revalidatePath("/goals", "layout");
    return NextResponse.json({ ok: true, id: saved.id, first: days[0], last: lastDay, sessions: sessions.length });
  }

  // ---- Planning ----
  const { data: recent } = await supabase
    .from("day_tasks")
    .select("day, title")
    .eq("user_id", user.id)
    .in("goal_id", [...subtree].slice(0, 300))
    .not("done_at", "is", null)
    .order("day", { ascending: false })
    .limit(15);

  const weekdays = [...new Set(input.weekdays)].sort((a, b) => a - b).map((d) => WEEKDAY_NAMES[d]);
  const modeLine =
    input.mode === "finish"
      ? "Mode: finish. Cover everything that is left of the goal across these sessions."
      : input.mode === "steady"
        ? "Mode: steady. Do the most useful part that fits; say in the note what is left."
        : remaining && Math.ceil(remaining / input.minutes) > days.length
          ? `Mode: until_done. This is the first round of about ${Math.ceil(remaining / input.minutes)} sessions; plan these ${days.length} from where he is.`
          : "Mode: until_done. These sessions should finish the goal.";
  const prompt = [
    goalBrief(life, input.goalId, recent ?? []),
    "",
    `The campaign: exactly ${days.length} sessions of about ${input.minutes} minutes, one a day on ${weekdays.join(", ")}, from ${formatDayLabel(days[0])} to ${formatDayLabel(days[days.length - 1])}.`,
    modeLine,
    input.note ? `What he says about where he is: ${input.note}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  let planned;
  try {
    planned = await callJson(sessionsSchema, sessionsSystem(), prompt, { thinking: "low" });
  } catch (cause) {
    const message = cause instanceof AiError ? cause.message : "Could not reach the planner.";
    return NextResponse.json({ error: message }, { status: 502 });
  }

  const parts = [...subtree].filter((id) => id !== input.goalId).map((id) => life.tree.byId.get(id)!);
  /** The part a session works on: the id the model gave, or, when it got the id wrong, the part its title names. */
  const resolvePart = (goalId: string | null, units: number | null, title: string): GoalNode | null => {
    if (goalId && goalId !== input.goalId && subtree.has(goalId)) return life.tree.byId.get(goalId) ?? null;
    if (!goalId && !units) return null;
    const named = title.toLowerCase();
    let best: GoalNode | null = null;
    for (const p of parts) {
      if (p.title.length >= 4 && named.includes(p.title.toLowerCase()) && (!best || p.title.length > best.title.length)) best = p;
    }
    return best;
  };

  const sessions = planned.sessions.slice(0, days.length).map((s, i) => {
    const part = resolvePart(s.goal_id, s.units, s.title);
    const units = part && s.units && s.units > 0 ? s.units : null;
    // A film or an episode takes as long as it takes, whatever the minutes a day.
    const natural = part && units ? Math.round(units * (unitMinutes(part) ?? 0)) : 0;
    const cap = input.mode === "steady" ? Math.max(input.minutes + 15, Math.min(CAMPAIGN_MAX_MINUTES, natural)) : CAMPAIGN_MAX_MINUTES;
    const steps = s.substeps.filter((step) => step.trim()).slice(0, 8);
    return {
      day: days[i],
      title: s.title,
      minutes: Math.max(5, Math.min(cap, Math.max(Math.round(s.minutes), natural))),
      details: s.details,
      substeps: steps.length > 0 ? steps : [s.title],
      goalId: part?.id ?? null,
      goalTitle: part?.title ?? null,
      units,
    };
  });

  return NextResponse.json({
    sessions,
    note: planned.note,
    remainingMin: remaining,
    totalSessions: remaining ? Math.ceil(remaining / input.minutes) : null,
  });
}
