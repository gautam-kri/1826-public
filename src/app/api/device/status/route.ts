import { NextResponse } from "next/server";

import { deviceStatus } from "@/lib/butler/status";
import { createAdminClient } from "@/lib/db/admin";
import { deviceFromRequest } from "@/lib/devices";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Days left, wasted and useful time today, the focus step, today's workout, Butler's last line. */
export async function GET(request: Request) {
  const device = await deviceFromRequest(request);
  if (!device) return NextResponse.json({ error: "Unknown device." }, { status: 401 });

  const status = await deviceStatus(createAdminClient(), device.userId);
  return NextResponse.json(status, { headers: { "cache-control": "no-store" } });
}
