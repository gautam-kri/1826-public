import { NextResponse } from "next/server";

import { nowIso, nowMs as clockMs } from "@/lib/clock";
import { butlerCaller } from "@/lib/butler/auth";
import { createAdminClient } from "@/lib/db/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * What Butler has said unprompted since `since` (ISO): a laptop or phone
 * apps poll this and speak each line once. At most the last ten, and nothing
 * older than six hours — a laptop opened in the morning does not read out
 * last night.
 */
export async function GET(request: Request) {
  const caller = await butlerCaller(request);
  if (!caller) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const sinceParam = new URL(request.url).searchParams.get("since");
  const floor = clockMs() - 6 * 3_600_000;
  const since = Math.max(floor, sinceParam ? Date.parse(sinceParam) || floor : floor);

  const { data, error } = await createAdminClient()
    .from("butler_messages")
    .select("id, content, event, url, created_at")
    .eq("user_id", caller.userId)
    .eq("role", "assistant")
    .eq("proactive", true)
    .gt("created_at", new Date(since).toISOString())
    .order("created_at", { ascending: true })
    .limit(10);
  if (error) return NextResponse.json({ error: "Could not read." }, { status: 500 });

  return NextResponse.json(
    {
      now: nowIso(),
      lines: (data ?? []).map((m) => ({ id: m.id, text: m.content, event: m.event, url: m.url, at: m.created_at })),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
