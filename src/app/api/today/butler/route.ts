import { NextResponse } from "next/server";

import { z } from "zod";

import { AiError } from "@/lib/ai/gemini";
import { changeDay } from "@/lib/butler/dayChange";
import { undoButlerDay, type UndoOp } from "@/lib/db/butlerDay";
import { createClient } from "@/lib/db/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 90;

const requestSchema = z.object({
  text: z.string().trim().min(1, "Tell Butler something first.").max(3000),
  taskId: z.uuid().nullable().optional(),
});

const undoSchema = z.object({ undo: z.array(z.record(z.string(), z.unknown())).max(60) });

/**
 * Telling Butler about the day, from the sheet on Today. The work is in
 * changeDay; undo is the same route with the list of what to take back.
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

  const asUndo = undoSchema.safeParse(body);
  if (asUndo.success) {
    await undoButlerDay(supabase, user.id, asUndo.data.undo as unknown as UndoOp[]);
    return NextResponse.json({ ok: true });
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: z.prettifyError(parsed.error) }, { status: 400 });

  try {
    const result = await changeDay(supabase, user.id, parsed.data.text, parsed.data.taskId ?? null);
    return NextResponse.json(result);
  } catch (cause) {
    const message = cause instanceof AiError ? cause.message : "Butler could not make sense of that just now.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
