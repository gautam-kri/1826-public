import { NextResponse } from "next/server";

import { now as clockNow } from "@/lib/clock";
import { classReminders } from "@/lib/butler/classes";
import { createAdminClient } from "@/lib/db/admin";
import { pushToOwner } from "@/lib/push/owner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/** A push this late is no longer worth sending: the moment has gone. */
const STALE_MS = 30 * 60_000;

/**
 * The every-minute pinger: pushes that must arrive on time. A reminder Butler
 * was asked to give, a class about to start.
 * Each is claimed before it is sent, so two overlapping pings send it once.
 * One Butler says aloud also becomes a line in the conversation.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "CRON_SECRET is not set." }, { status: 500 });
  if (request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const admin = createAdminClient();
  const now = clockNow();

  // Classes starting soon become scheduled pushes first, so they go out below.
  const classes = await classReminders(admin, now);

  const { data: due } = await admin
    .from("scheduled_pushes")
    .select("*")
    .is("sent_at", null)
    .is("cancelled_at", null)
    .lte("fire_at", now.toISOString())
    .order("fire_at")
    .limit(50);

  let sent = 0;
  let skipped = 0;

  for (const push of due ?? []) {
    // Claim it: only the ping that flips sent_at goes on to send.
    const { data: claimed } = await admin
      .from("scheduled_pushes")
      .update({ sent_at: now.toISOString() })
      .eq("id", push.id)
      .is("sent_at", null)
      .select("id")
      .maybeSingle();
    if (!claimed) continue;

    if (now.getTime() - Date.parse(push.fire_at) > STALE_MS) {
      skipped += 1;
      continue;
    }

    let url = push.url;
    if (push.speak) {
      const { data: line } = await admin
        .from("butler_messages")
        .insert({
          user_id: push.user_id,
          role: "assistant",
          content: push.body,
          channel: "push",
          proactive: true,
          event: push.kind,
          url: push.url,
        })
        .select("id")
        .single();
      if (line) url = `${push.url}${push.url.includes("?") ? "&" : "?"}butler=${line.id}`;
    }

    const result = await pushToOwner(
      admin,
      push.user_id,
      { title: push.title, body: push.body, url, tag: `${push.kind}-${push.ref ?? push.id}`, butler: push.speak },
      { TTL: 15 * 60, urgency: "high" },
    );
    sent += result.sent;
  }

  return NextResponse.json({ ok: true, at: now.toISOString(), due: due?.length ?? 0, sent, skipped, classes });
}
