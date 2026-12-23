import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

import { z } from "zod";

import { AiError, callJson } from "@/lib/ai/gemini";
import { funLogSchema, funLogSystem } from "@/lib/ai/prompts/life";
import { START_DATE } from "@/lib/constants";
import { allRows } from "@/lib/db/paged";
import { createClient } from "@/lib/db/server";
import { bumpPlan } from "@/lib/db/today";
import { formatDayLabel, localDay } from "@/lib/engine/dates";
import { funPlanSchema, type FunPlan } from "@/lib/life/funPlan";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const requestSchema = z.union([
  z.object({ commit: z.literal(false), text: z.string().trim().min(3, "Say what you did.").max(1500) }),
  z.object({ commit: z.literal(true), plan: funPlanSchema }),
]);

/** A day inside 1826 and not in the future, or null. */
function clampDay(d: string | null, today: string): string | null {
  if (!d) return null;
  if (d < START_DATE) return START_DATE;
  return d > today ? today : d;
}

/**
 * "From 9 to 18 May I went north by ferry and saw a lighthouse and a night
 * market": the days turn pink as leave, "Ferry north" goes on the Fun tab as
 * done, and what he did there is ticked off, "achieved in Ferry north". The
 * model reads it; he sees what will happen; then it is saved.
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

  const today = localDay();
  // Paged: the Fun tab passes a thousand rows (a long bucket list), and one read stops there.
  const { rows: items } = await allRows((lo, hi) =>
    supabase.from("fun_items").select("id, parent_id, title, done_on").eq("user_id", user.id).order("sort").order("id").range(lo, hi),
  );
  const byId = new Map(items.map((r) => [r.id, r]));

  // ---- Reading the line ----
  if (!parsed.data.commit) {
    // The main things and their sub-things; deeper ones (a list of hundreds, in tiers) stay out of the prompt.
    const depth = (r: (typeof items)[number]) => {
      let d = 0;
      for (let p = r.parent_id ? byId.get(r.parent_id) : undefined; p && d < 5; p = p.parent_id ? byId.get(p.parent_id) : undefined) d += 1;
      return d;
    };
    const list = items
      .filter((r) => depth(r) <= 1)
      .map((r) => {
        const parent = r.parent_id ? byId.get(r.parent_id) : null;
        return `${r.id} | ${r.title}${parent ? ` (under ${parent.title})` : ""} | ${r.done_on ? "done" : "not yet"}`;
      })
      .join("\n");
    let read;
    try {
      read = await callJson(funLogSchema, funLogSystem(`${formatDayLabel(today)} (${today})`, list || "(empty)"), parsed.data.text, { thinking: "low" });
    } catch (cause) {
      return NextResponse.json({ error: cause instanceof AiError ? cause.message : "Could not reach the model." }, { status: 502 });
    }
    const known = (id: string | null) => (id && byId.has(id) ? id : null);
    let start = clampDay(read.main?.start_day ?? null, today);
    let end = clampDay(read.main?.end_day ?? null, today);
    if (start && end && end < start) [start, end] = [end, start];
    if (start && !end) end = start;
    const plan: FunPlan = {
      main: read.main
        ? { title: read.main.title, startDay: start, endDay: end, description: read.main.description, existingId: known(read.main.existing_id) }
        : null,
      away: Boolean(read.away && start && end),
      friendTrip: read.friend_trip,
      items: read.items
        // The trip itself is the main item, not one of the things done on it.
        .filter((it) => !(read.main?.existing_id && it.existing_id === read.main.existing_id))
        .map((it) => {
          const id = known(it.existing_id);
          return { title: it.title, existingId: id, existingTitle: id ? (byId.get(id)?.title ?? null) : null, doneOn: clampDay(it.done_on, today) };
        }),
    };
    return NextResponse.json({ plan });
  }

  // ---- Saving what he saw ----
  const plan = parsed.data.plan;
  const main = plan.main;
  const doneDay = clampDay(main?.endDay ?? null, today) ?? today;
  let mainId: string | null = null;
  const { data: last } = await supabase.from("fun_items").select("sort").eq("user_id", user.id).order("sort", { ascending: false }).limit(1).maybeSingle();
  let sort = (last?.sort ?? 0) + 1;

  if (main) {
    const start = clampDay(main.startDay, today);
    const end = clampDay(main.endDay, today) ?? start;
    if (main.existingId && byId.has(main.existingId)) {
      mainId = main.existingId;
      await supabase
        .from("fun_items")
        .update({ done_on: doneDay, ...(start ? { start_day: start, end_day: end } : {}), ...(main.description ? { description: main.description } : {}) })
        .eq("user_id", user.id)
        .eq("id", mainId);
    } else {
      const { data: added, error } = await supabase
        .from("fun_items")
        .insert({ user_id: user.id, title: main.title, description: main.description || null, start_day: start, end_day: end, done_on: doneDay, sort: sort++ })
        .select("id")
        .single();
      if (error || !added) return NextResponse.json({ error: "Could not save it." }, { status: 500 });
      mainId = added.id;
    }

    if (plan.away && start && end) {
      const { data: same } = await supabase.from("vacations").select("id").eq("user_id", user.id).eq("start_day", start).eq("end_day", end).maybeSingle();
      if (!same) await supabase.from("vacations").insert({ user_id: user.id, start_day: start, end_day: end, reason: main.title.slice(0, 300), fun_item_id: mainId });
      if (end >= today) await bumpPlan(supabase, user.id);
    }
  }

  for (const it of plan.items) {
    const on = clampDay(it.doneOn, today) ?? doneDay;
    if (it.existingId && byId.has(it.existingId)) {
      await supabase
        .from("fun_items")
        .update({ done_on: on, note: main ? `achieved in ${main.title}`.slice(0, 300) : null })
        .eq("user_id", user.id)
        .eq("id", it.existingId);
    } else {
      await supabase.from("fun_items").insert({ user_id: user.id, parent_id: mainId, title: it.title, done_on: on, sort: sort++ });
    }
  }

  if (plan.friendTrip) {
    const { data: trips } = await supabase.from("life_goals").select("id").eq("user_id", user.id).eq("key", "main.kin.trips").maybeSingle();
    if (trips) await supabase.from("progress_events").insert({ user_id: user.id, goal_id: trips.id, day: doneDay, units: 1, note: (main?.title ?? "A trip with friends").slice(0, 600) });
  }

  revalidatePath("/fun");
  revalidatePath("/now");
  revalidatePath("/today");
  revalidatePath("/goals", "layout");
  revalidatePath("/rank");
  return NextResponse.json({ ok: true, mainId });
}
