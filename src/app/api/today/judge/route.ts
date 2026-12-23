import { NextResponse } from "next/server";

import { z } from "zod";

import { AiError } from "@/lib/ai/gemini";
import { judgeText } from "@/lib/db/judge";
import { loadLife } from "@/lib/db/life";
import { createClient } from "@/lib/db/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const requestSchema = z.object({
  text: z.string().trim().min(1, "Say what it is.").max(600),
  mode: z.enum(["add", "log"]),
  goalId: z.uuid().nullable().optional(),
  minutes: z.number().int().min(0).max(600).nullable().optional(),
});

/**
 * A few typed words turned into a checklist item: which goal it serves and
 * how much. The model judges; the engine works out what that does to
 * the bar; nothing is saved until he confirms.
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
  const { text, mode, goalId, minutes } = parsed.data;

  const life = await loadLife(supabase, user.id);
  try {
    return NextResponse.json(await judgeText(life, { text, mode, goalId, minutes }));
  } catch (cause) {
    const message = cause instanceof AiError ? cause.message : "Could not read that. Add it plainly instead.";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
