import { after, NextResponse } from "next/server";

import { z } from "zod";

import { butlerCaller } from "@/lib/butler/auth";
import { afterReply, respond, type Channel } from "@/lib/butler/chat";
import { createAdminClient } from "@/lib/db/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const schema = z.object({
  text: z.string().trim().min(1, "Say something first.").max(4000),
});

/**
 * Talking to Butler: from the app with its session, or from anything
 * holding a device key. The reply comes back as text; its speech is
 * fetched separately from /api/butler/speech, so the words appear at once.
 */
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

  const channel: Channel = caller.via === "laptop" ? "laptop" : caller.via === "phone" ? "phone" : "app";
  const admin = createAdminClient();
  const reply = await respond(admin, caller.userId, { text: parsed.data.text, channel });

  // Learning from what he said never holds up the answer.
  after(() => afterReply(admin, caller.userId, parsed.data.text, reply));

  return NextResponse.json({ id: reply.id, text: reply.text, actions: reply.actions, provider: reply.provider });
}
