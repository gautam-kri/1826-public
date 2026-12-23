import { NextResponse } from "next/server";

import { z } from "zod";

import { createClient } from "@/lib/db/server";
import { inWindow } from "@/lib/engine/dates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  course: z.string().trim().min(1).max(40),
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startMin: z.number().int().min(0).max(1439),
  attended: z.boolean(),
});

/** "Went" or "Skipped" on the notification after a class, or the same from the Butler page. */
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
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: z.prettifyError(parsed.error) }, { status: 400 });
  if (!inWindow(parsed.data.day)) return NextResponse.json({ error: "Outside 1826." }, { status: 400 });

  const { course, day, startMin, attended } = parsed.data;
  const { error } = await supabase
    .from("attendance")
    .upsert(
      { user_id: user.id, course, day, start_min: startMin, attended },
      { onConflict: "user_id,course,day,start_min" },
    );
  if (error) return NextResponse.json({ error: "Could not record it." }, { status: 500 });

  return NextResponse.json({ ok: true });
}
