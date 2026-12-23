import { NextResponse } from "next/server";

import { createClient } from "@/lib/db/server";
import { nowIso } from "@/lib/clock";
import { localDay } from "@/lib/engine/dates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Every table the owner's data lives in. Ordered for readability. */
const TABLES = [
  "settings",
  "life_goals",
  "routines",
  "campaigns",
  "day_tasks",
  "progress_events",
  "day_notes",
  "fun_items",
  "vacations",
  "game_rewards",
  "canteen_menus",
  "butler_messages",
  "butler_memories",
  "butler_usage",
  "classes",
  "attendance",
] as const;

/**
 * Everything, as one JSON file.
 *
 * RLS scopes each read to the owner, so this cannot export anyone else's rows.
 * push_subscriptions and device_tokens are deliberately left out: they are
 * credentials rather than records worth keeping a copy of.
 */
export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const data: Record<string, unknown[]> = {};

  for (const table of TABLES) {
    const { data: rows, error } = await supabase.from(table).select("*");
    if (error) {
      return NextResponse.json({ error: `Could not read ${table}.` }, { status: 500 });
    }
    data[table] = rows ?? [];
  }

  const day = localDay();
  const payload = {
    exportedAt: nowIso(),
    day,
    email: user.email,
    data,
  };

  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="1826-export-${day}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
