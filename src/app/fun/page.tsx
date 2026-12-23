import { redirect } from "next/navigation";

import { FunView, type FunCardView, type FunLink } from "@/components/fun/FunView";
import { ensureSeeded, loadLife } from "@/lib/db/life";
import { createClient } from "@/lib/db/server";
import { addDays, localDay } from "@/lib/engine/dates";
import { sortFun } from "@/lib/engine/fun";
import { START_DATE } from "@/lib/constants";

export const dynamic = "force-dynamic";

function readLinks(v: unknown): FunLink[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((l): l is { label: string; url: string } => Boolean(l) && typeof l === "object" && typeof (l as { label?: unknown }).label === "string" && typeof (l as { url?: unknown }).url === "string")
    .map((l) => ({ label: l.label, url: l.url }));
}

/** The Fun tab. */
export default async function FunPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  await ensureSeeded(supabase, user.id);
  const today = localDay();
  const [life, { data: leave }] = await Promise.all([loadLife(supabase, user.id), supabase.from("vacations").select("start_day, end_day, fun_item_id").eq("user_id", user.id)]);

  const rows = life.fun.rows;
  const progress = life.fun.progress;
  const leaveFor = new Set((leave ?? []).map((l) => l.fun_item_id).filter(Boolean));
  const kidsOf = new Map<string, typeof rows>();
  for (const r of rows) {
    if (!r.parentId) continue;
    kidsOf.set(r.parentId, [...(kidsOf.get(r.parentId) ?? []), r]);
  }
  const card = (r: (typeof rows)[number]): FunCardView => ({
    id: r.id,
    title: r.title,
    description: r.description,
    links: readLinks(r.links),
    doneOn: r.done_on,
    startDay: r.start_day,
    endDay: r.end_day,
    note: r.note,
    progress: progress.get(r.id) ?? 0,
    leave: leaveFor.has(r.id),
    kids: sortFun(kidsOf.get(r.id) ?? [], progress).map(card),
  });
  const items = sortFun(
    rows.filter((r) => !r.parentId),
    progress,
  ).map(card);

  // Days of lore: leave days inside 1826 so far.
  const lore = new Set<string>();
  for (const l of leave ?? []) {
    const from = l.start_day < START_DATE ? START_DATE : l.start_day;
    const to = l.end_day > today ? today : l.end_day;
    for (let d = from; d <= to; d = addDays(d, 1)) lore.add(d);
  }

  return <FunView items={items} completion={life.fun.completion} doneCount={life.fun.done} loreDays={lore.size} today={today} />;
}
