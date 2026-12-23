import { redirect } from "next/navigation";

import { GoalEditor, type EditableGoal } from "@/components/settings/GoalEditor";
import { BackToSettings } from "@/components/settings/PlanLinks";
import { PageHeader } from "@/components/ui/PageHeader";
import { ensureSeeded, loadLife } from "@/lib/db/life";
import { createClient } from "@/lib/db/server";

export const dynamic = "force-dynamic";

/** Settings → Goals: every goal, editable; the watch list's titles live on their own page. */
export default async function GoalSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  await ensureSeeded(supabase, user.id);
  const life = await loadLife(supabase, user.id);
  const watchList = life.keyToId.get("vault.classics") ?? null;

  const goals: EditableGoal[] = life.rows
    .filter((r) => !(watchList && r.parent_id === watchList))
    .map((r) => ({
      id: r.id,
      parentId: r.parent_id,
      category: r.category,
      key: r.key,
      title: r.title,
      tagline: r.tagline,
      description: r.description,
      quote: r.quote,
      model: r.model,
      unit: r.unit,
      startValue: r.start_value === null ? null : Number(r.start_value),
      targetValue: r.target_value === null ? null : Number(r.target_value),
      currentValue: r.current_value === null ? null : Number(r.current_value),
      estHours: r.est_hours === null ? null : Number(r.est_hours),
      weight: Number(r.weight),
      status: r.status,
      endDate: r.end_date,
      progress: life.progress.get(r.id) ?? 0,
      reading: r.model === "metric" ? (life.inputs.totals.get(r.id)?.value ?? (r.current_value === null ? null : Number(r.current_value))) : null,
      hiddenParts: r.id === watchList ? (life.tree.children.get(r.id) ?? []).length : 0,
    }));

  return (
    <>
      <BackToSettings />
      <PageHeader title="Goals" />
      <p className="mb-8 max-w-[60ch] text-sec text-text-3">
        The Goals tab shows these; this is where they change. Tap a goal for its buttons. Break a goal down and the model proposes its parts; you keep what you want. Deleting a goal deletes its parts and their history.
      </p>
      <GoalEditor goals={goals} />
    </>
  );
}
