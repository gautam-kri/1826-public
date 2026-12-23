import { NextResponse } from "next/server";

import { z } from "zod";

import { LAST_DATE_LABEL } from "@/lib/constants";
import { AiError, callJson } from "@/lib/ai/gemini";
import { breakdownSchema, breakdownSystem } from "@/lib/ai/prompts/life";
import { loadLife } from "@/lib/db/life";
import { createClient } from "@/lib/db/server";
import { goalPath } from "@/lib/db/todayView";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const requestSchema = z.object({
  goalId: z.uuid(),
  note: z.string().trim().max(600).default(""),
});

/**
 * Subgoals for a goal: the model proposes, he edits and keeps what he
 * wants in Settings; nothing is saved here.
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

  const life = await loadLife(supabase, user.id);
  const row = life.rows.find((r) => r.id === parsed.data.goalId);
  if (!row) return NextResponse.json({ error: "That goal is gone." }, { status: 404 });
  const existing = (life.tree.children.get(row.id) ?? []).map((k) => `- ${k.title}`);

  const prompt = [
    `Goal: ${goalPath(life, row.id)}`,
    row.tagline ? `What it is for: ${row.tagline}` : "",
    row.description ? `About it: ${row.description}` : "",
    row.end_date ? `Due by ${row.end_date}.` : `Due by ${LAST_DATE_LABEL}, the last day of the plan.`,
    existing.length > 0 ? `It already has:\n${existing.join("\n")}` : "",
    parsed.data.note ? `What he says: ${parsed.data.note}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const { children } = await callJson(breakdownSchema, breakdownSystem(), prompt);
    return NextResponse.json({
      children: children.map((c) => ({
        title: c.title,
        model: c.model,
        unit: c.unit,
        target: c.model === "effort" ? null : c.target,
        estHours: c.est_hours,
        weight: c.weight,
      })),
    });
  } catch (cause) {
    return NextResponse.json({ error: cause instanceof AiError ? cause.message : "Could not reach the model." }, { status: 502 });
  }
}
