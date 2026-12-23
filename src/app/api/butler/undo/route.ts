import { NextResponse } from "next/server";

import { z } from "zod";

import { butlerCaller } from "@/lib/butler/auth";
import { undoAction, type ButlerAction } from "@/lib/butler/tools";
import { createAdminClient } from "@/lib/db/admin";
import type { Json } from "@/lib/db/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({ messageId: z.uuid(), actionId: z.uuid() });

/** Takes back one thing Butler did, from the Undo under its reply. */
export async function POST(request: Request) {
  let body: Record<string, unknown> = {};
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Expected a JSON body." }, { status: 400 });
  }
  const caller = await butlerCaller(request, body);
  if (!caller) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const parsed = schema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: z.prettifyError(parsed.error) }, { status: 400 });

  const admin = createAdminClient();
  const { data: message } = await admin
    .from("butler_messages")
    .select("id, actions")
    .eq("user_id", caller.userId)
    .eq("id", parsed.data.messageId)
    .maybeSingle();
  const actions = (Array.isArray(message?.actions) ? message.actions : []) as unknown as Array<ButlerAction & { undone?: boolean }>;
  const target = actions.find((a) => a.id === parsed.data.actionId);
  if (!message || !target) return NextResponse.json({ error: "Nothing to undo." }, { status: 404 });
  if (target.undone) return NextResponse.json({ ok: true });
  if (!target.undo) return NextResponse.json({ error: "That one cannot be undone from here." }, { status: 400 });

  const ok = await undoAction(admin, caller.userId, target.undo);
  if (!ok) return NextResponse.json({ error: "Could not undo it." }, { status: 500 });

  await admin
    .from("butler_messages")
    .update({ actions: actions.map((a) => (a.id === target.id ? { ...a, undone: true } : a)) as unknown as Json })
    .eq("id", message.id);
  return NextResponse.json({ ok: true });
}
