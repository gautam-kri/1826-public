import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { callJson } from "@/lib/ai/gemini";
import { dietSchema, dietSystem, quoteSchema, quoteSystem } from "@/lib/ai/prompts/life";
import { readTarget } from "@/lib/db/today";
import type { Database } from "@/lib/db/types";
import { isoWeekday } from "@/lib/engine/classes";
import { dayIndex, daysLeft, type DayString } from "@/lib/engine/dates";

type Db = SupabaseClient<Database>;

/**
 * The line to carry today, written once a day from the list and kept with the
 * day: a dry remark at first glance and, on a second read, about keeping on.
 * Returns it, or null if the model could not be reached (or has no key).
 */
export async function ensureQuote(db: Db, userId: string, day: DayString): Promise<string | null> {
  const { data: notes } = await db.from("day_notes").select("quote").eq("user_id", userId).eq("day", day).maybeSingle();
  if (notes?.quote) return notes.quote;

  const { data: tasks } = await db.from("day_tasks").select("title, minutes").eq("user_id", userId).eq("day", day).order("sort");
  if (!tasks || tasks.length === 0) return null;
  const { data: leave } = await db
    .from("vacations")
    .select("*")
    .eq("user_id", userId)
    .lte("start_day", day)
    .gte("end_day", day)
    .limit(1)
    .maybeSingle();

  try {
    const when = `Day ${dayIndex(day)} of 1826: ${daysLeft(day)} days left.`;
    const { quote } = await callJson(
      quoteSchema,
      quoteSystem(),
      leave?.kind === "sick"
        ? `${when}\nToday is a sick day: ${leave.reason}. Nothing is due; he is resting.`
        : leave
          ? `${when}\nHe is on leave today: ${leave.reason}. The list is light.`
          : `${when}\nToday's list, in order:\n${tasks.map((t) => `- ${t.title} (${t.minutes} min)`).join("\n")}`,
    );
    const clean = quote.replace(/^["“]|["”]$/g, "").trim();
    await db.from("day_notes").upsert({ user_id: userId, day, quote: clean }, { onConflict: "user_id,day" });
    return clean;
  } catch {
    return null;
  }
}

const MEALS = ["breakfast", "lunch", "snacks", "dinner"] as const;
const WEEKDAY_NAME = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

/**
 * What to eat from today's canteen menu, written once a day when he uses
 * the menu, kept with the day, and shown inside the calorie task. Returns it,
 * or null when there is no menu or the model could not be reached.
 */
export async function ensureDiet(db: Db, userId: string, day: DayString): Promise<string | null> {
  const [{ data: settings }, { data: notes }] = await Promise.all([
    db.from("settings").select("use_canteen_menu, kcal_target").eq("user_id", userId).maybeSingle(),
    db.from("day_notes").select("diet").eq("user_id", userId).eq("day", day).maybeSingle(),
  ]);
  if (!settings?.use_canteen_menu) return null;
  if (notes?.diet) return notes.diet;

  const weekday = isoWeekday(day);
  const { data: menuRow } = await db.from("canteen_menus").select("menu").eq("user_id", userId).maybeSingle();
  const menu = menuRow?.menu && typeof menuRow.menu === "object" && !Array.isArray(menuRow.menu) ? (menuRow.menu as Record<string, unknown>)[String(weekday)] : null;
  if (!menu || typeof menu !== "object") return null;
  const meals = menu as Record<string, unknown>;

  // Today's limit is the calorie task's, which already allows for days gone over.
  const { data: targets } = await db.from("day_tasks").select("target").eq("user_id", userId).eq("day", day).eq("kind", "target");
  const kcal = (targets ?? []).map((t) => readTarget(t.target)).find((t) => t?.unit === "kcal")?.max ?? settings.kcal_target;
  if (!targets || targets.length === 0) return null;

  const lines = MEALS.map((m) => {
    const dishes = Array.isArray(meals[m]) ? (meals[m] as unknown[]).filter((d): d is string => typeof d === "string") : [];
    return `${m[0].toUpperCase()}${m.slice(1)}: ${dishes.length > 0 ? dishes.join(", ") : "nothing listed"}`;
  });

  try {
    const { text } = await callJson(dietSchema, dietSystem(kcal), `Today is ${WEEKDAY_NAME[weekday]}. The canteen menu:\n${lines.join("\n")}`, { thinking: "low" });
    await db.from("day_notes").upsert({ user_id: userId, day, diet: text.trim() }, { onConflict: "user_id,day" });
    return text.trim();
  } catch {
    return null;
  }
}
