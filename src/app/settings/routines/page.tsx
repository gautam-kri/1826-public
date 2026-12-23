import { redirect } from "next/navigation";

import { BackToSettings } from "@/components/settings/PlanLinks";
import { RoutineEditor, type EditableRoutine } from "@/components/settings/RoutineEditor";
import { PageHeader } from "@/components/ui/PageHeader";
import { ensureSeeded, loadLife } from "@/lib/db/life";
import { createClient } from "@/lib/db/server";
import { readStrings, readTarget } from "@/lib/db/today";
import { goalOptions } from "@/lib/db/todayView";

export const dynamic = "force-dynamic";

function readVariants(v: unknown): EditableRoutine["variants"] {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  const out: EditableRoutine["variants"] = {};
  for (const [day, raw] of Object.entries(v as Record<string, unknown>)) {
    if (!/^[1-7]$/.test(day) || !raw || typeof raw !== "object") continue;
    const o = raw as Record<string, unknown>;
    out[day] = {
      ...(typeof o.title === "string" ? { title: o.title } : {}),
      ...(typeof o.details === "string" ? { details: o.details } : {}),
      ...(Array.isArray(o.substeps) ? { substeps: o.substeps.filter((s): s is string => typeof s === "string") } : {}),
      ...(typeof o.minutes === "number" ? { minutes: o.minutes } : {}),
    };
  }
  return out;
}

/** Settings → routines. */
export default async function RoutinesPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  await ensureSeeded(supabase, user.id);
  const [life, { data: rows }] = await Promise.all([
    loadLife(supabase, user.id),
    supabase.from("routines").select("*").eq("user_id", user.id).order("sort").order("created_at"),
  ]);

  // The watch list's titles are not things a routine works toward.
  const watchList = life.keyToId.get("vault.classics");
  const watchTitles = new Set(life.rows.filter((r) => watchList && r.parent_id === watchList).map((r) => r.id));
  const routines: EditableRoutine[] = (rows ?? []).map((r) => ({
    id: r.id,
    key: r.key,
    title: r.title,
    details: r.details,
    substeps: readStrings(r.substeps),
    weekdays: r.weekdays,
    variants: readVariants(r.variants),
    slot: r.slot,
    atMin: r.at_min,
    minutes: r.minutes,
    kind: r.kind,
    target: readTarget(r.target),
    xp: r.xp,
    goalId: r.goal_id,
    onLeave: r.on_leave,
    active: r.active,
  }));

  return (
    <>
      <BackToSettings />
      <PageHeader title="Routines" />
      <p className="mb-8 max-w-[60ch] text-sec text-text-3">
        What goes on every day&apos;s list. A set time pins it; otherwise it is fitted into the day. Changes reach today&apos;s list straight away; ticks already made stay.
      </p>
      <RoutineEditor routines={routines} goals={goalOptions(life).filter((g) => !watchTitles.has(g.id)).map((g) => ({ id: g.id, path: g.path }))} />
    </>
  );
}
