import { NextResponse } from "next/server";

import { butlerCaller } from "@/lib/butler/auth";
import { speechFor } from "@/lib/butler/speech";
import { createAdminClient } from "@/lib/db/admin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * One Butler message, spoken (MP3). 204 when there is no voice to give —
 * no ElevenLabs key, or the month's credits are gone — and the device then
 * speaks with its own.
 */
export async function GET(request: Request) {
  const caller = await butlerCaller(request);
  if (!caller) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const id = new URL(request.url).searchParams.get("m");
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: "Which message?" }, { status: 400 });

  const audio = await speechFor(createAdminClient(), caller.userId, id);
  if (!audio) return new NextResponse(null, { status: 204 });

  return new NextResponse(audio, {
    headers: {
      "content-type": "audio/mpeg",
      "cache-control": "private, max-age=604800, immutable",
    },
  });
}
