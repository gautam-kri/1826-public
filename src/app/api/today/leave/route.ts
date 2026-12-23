import { NextResponse } from "next/server";

import { revalidatePath } from "next/cache";

import { z } from "zod";

import { AiError, callJson } from "@/lib/ai/gemini";
import { leaveMemoSchema, leaveSystem } from "@/lib/ai/prompts/life";
import { loadLife } from "@/lib/db/life";
import { createClient } from "@/lib/db/server";
import { bumpPlan, carryState, leaveOn, loadPlanContext, planAhead, rampStateFor } from "@/lib/db/today";
import { addDays, inWindow, localDay } from "@/lib/engine/dates";
import { DESK_METERS, meterPoints, rootOf, type MeterKey } from "@/lib/engine/goals";
import { leaveImpact, type PlannedTask } from "@/lib/engine/impact";
import { rampBudget, RAMP_COUNTED_FROM, RAMP_DEADLINE } from "@/lib/engine/ramp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DAY = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const requestSchema = z.object({
  start: DAY,
  end: DAY,
  reason: z.string().trim().min(1, "Give a reason.").max(300),
  funItemId: z.uuid().nullable().optional(),
  commit: z.boolean().default(false),
  memo: z.string().max(4000).nullable().optional(),
});

/**
 * Applying for leave. The preview adds up what those days would have
 * held and has Butler say what it costs; taking it saves the leave (and, for a
 * reason of his own, a new item on the Fun tab), and the days turn pink.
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
  const { start, end, reason, funItemId, commit, memo } = parsed.data;

  const today = localDay();
  if (end < start) return NextResponse.json({ error: "The leave ends before it starts." }, { status: 400 });
  if (start < today) return NextResponse.json({ error: "Leave starts today or later. For a trip already taken, log it on the Fun tab." }, { status: 400 });
  if (!inWindow(start) || !inWindow(end)) return NextResponse.json({ error: "Outside 1826." }, { status: 400 });
  if (addDays(start, 60) < end) return NextResponse.json({ error: "Two months at most at a time." }, { status: 400 });

  if (commit) {
    let funId = funItemId ?? null;
    if (!funId) {
      const { data: fun } = await supabase
        .from("fun_items")
        .insert({ user_id: user.id, title: reason, start_day: start, end_day: end, description: "Taken as leave." })
        .select("id")
        .single();
      funId = fun?.id ?? null;
    }
    const { error } = await supabase.from("vacations").insert({ user_id: user.id, start_day: start, end_day: end, reason, fun_item_id: funId, memo: memo ?? null });
    if (error) return NextResponse.json({ error: "Could not save the leave." }, { status: 500 });
    if (start <= today) await bumpPlan(supabase, user.id);
    for (const path of ["/today", "/now", "/fun", "/rank", "/goals"]) revalidatePath(path);
    return NextResponse.json({ ok: true });
  }

  // What those days would have held.
  const life = await loadLife(supabase, user.id);
  const ctx = await loadPlanContext(supabase, user.id, life);
  const planned: PlannedTask[] = [];
  let days = 0;
  const [carry, ramp] = await Promise.all([carryState(supabase, user.id, start, ctx), rampStateFor(supabase, user.id, start)]);
  const ahead = planAhead({ ...ctx, leave: [] }, start, end, carry, ramp);
  for (const { day: d, plan } of ahead) {
    days += 1;
    for (const t of plan.tasks) {
      planned.push({
        day: d,
        source: t.source,
        ref: t.ref,
        title: t.title,
        minutes: t.minutes,
        xp: t.xp,
        rootTitle: t.goalId ? (rootOf(life.tree, t.goalId)?.title ?? null) : null,
        effects: t.effects,
        campaignId: t.campaignId,
      });
    }
  }
  const impact = leaveImpact(planned, days);

  // Meter points those counters would have earned.
  const lostCounters = { ...life.inputs.counters };
  for (const [counter, amount] of Object.entries(impact.counters)) {
    const prev = lostCounters[counter] ?? { sum: 0, max: 0 };
    lostCounters[counter] = { sum: prev.sum + amount, max: prev.max };
  }
  const meters = (Object.keys(DESK_METERS) as MeterKey[])
    .map((m) => ({
      meter: DESK_METERS[m].title,
      points: Math.round((meterPoints(m, lostCounters).points - meterPoints(m, life.inputs.counters).points) * 10) / 10,
    }))
    .filter((m) => m.points > 0);
  const slips = Object.entries(impact.campaignSlip).map(([id, n]) => ({
    campaign: ctx.campaigns.find((c) => c.id === id)?.title ?? "A campaign",
    days: n,
  }));

  // Before the sprint's deadline three days off are already in the plan: what is left of them, and whether this fits.
  let planned3 = "";
  if (start <= RAMP_DEADLINE && end >= RAMP_COUNTED_FROM) {
    const from = today > RAMP_COUNTED_FROM ? today : RAMP_COUNTED_FROM;
    const now = await rampStateFor(supabase, user.id, from);
    const before = rampBudget(from, now, (d) => leaveOn(d, ctx.leave) !== null).inHand ?? 0;
    const after = rampBudget(from, now, (d) => leaveOn(d, ctx.leave) !== null || (d >= start && d <= end)).inHand ?? 0;
    planned3 =
      after >= 0
        ? `Days off were already planned before August: ${before} in hand, ${after} after this leave. The work still fits in the days that are left, so this costs the plan nothing.`
        : `Days off were already planned before August, ${Math.max(0, before)} still in hand; this leave takes ${-after} more than that, so about ${-after * 4} hours of work run into August.`;
  }

  const facts = [
    `Leave: ${start} to ${end} (${days} days). Reason: ${reason}.`,
    planned3,
    `It would have held ${Math.round(impact.minutes / 60)} hours of work and ${impact.xp} XP.`,
    `By goal: ${impact.byGoal.map((g) => `${g.goal} ${Math.round(g.minutes / 60)} h (${g.tasks} tasks)`).join("; ") || "nothing"}.`,
    Object.keys(impact.counters).length ? `Desk counters not moved: ${Object.entries(impact.counters).map(([k, v]) => `${k} ${v}`).join(", ")}.` : "",
    meters.length ? `Meter points not earned: ${meters.map((m) => `${m.meter} ${m.points}`).join(", ")}.` : "",
    slips.length ? `Campaigns that finish later: ${slips.map((s) => `${s.campaign} by ${s.days} days`).join("; ")}.` : "",
    impact.notable.length ? `Dated things missed: ${impact.notable.map((n) => `${n.day}: ${n.title}`).join("; ")}.` : "",
  ]
    .filter(Boolean)
    .join("\n");

  let butlerMemo: string;
  try {
    butlerMemo = (await callJson(leaveMemoSchema, leaveSystem(), facts)).memo;
  } catch (cause) {
    butlerMemo =
      cause instanceof AiError
        ? `Granted, sir. It costs ${Math.round(impact.minutes / 60)} hours of work and ${impact.xp} XP, but life must have lore.`
        : "Granted, sir.";
  }

  return NextResponse.json({ impact, meters, slips, memo: butlerMemo, days });
}
