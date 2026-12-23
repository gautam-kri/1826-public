import { NextResponse } from "next/server";

import { z } from "zod";

import { AiError, callJson } from "@/lib/ai/gemini";
import { menuSchema, menuSystem } from "@/lib/ai/prompts/life";
import { createClient } from "@/lib/db/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const requestSchema = z.object({
  /** The spreadsheet's rows as the browser read them, cells as text. */
  rows: z.array(z.array(z.string().max(400)).max(40)).min(1).max(400),
});

/**
 * The canteen menu read from his spreadsheet: the model sorts the cells
 * into days and meals; he checks it in Settings before it is saved.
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

  const text = parsed.data.rows
    .map((row) => row.map((cell) => cell.replace(/\s+/g, " ").trim()).join(" | "))
    .filter((line) => line.replace(/[|\s]/g, "") !== "")
    .join("\n")
    .slice(0, 60_000);
  if (!text) return NextResponse.json({ error: "That sheet is empty." }, { status: 400 });

  try {
    const { menu } = await callJson(menuSchema, menuSystem(), text, { thinking: "low" });
    const clean = Object.fromEntries(
      Object.entries(menu).map(([day, meals]) => [
        day,
        {
          breakfast: meals.breakfast.map((d) => d.trim()).filter(Boolean),
          lunch: meals.lunch.map((d) => d.trim()).filter(Boolean),
          snacks: meals.snacks.map((d) => d.trim()).filter(Boolean),
          dinner: meals.dinner.map((d) => d.trim()).filter(Boolean),
        },
      ]),
    );
    if (Object.keys(clean).length === 0) return NextResponse.json({ error: "No days found in that sheet." }, { status: 422 });
    return NextResponse.json({ menu: clean });
  } catch (cause) {
    return NextResponse.json({ error: cause instanceof AiError ? cause.message : "Could not reach the model." }, { status: 502 });
  }
}
