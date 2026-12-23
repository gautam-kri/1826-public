import { redirect } from "next/navigation";

import { BackToSettings } from "@/components/settings/PlanLinks";
import { WatchList, type Title } from "@/components/settings/WatchList";
import { PageHeader } from "@/components/ui/PageHeader";
import { ensureSeeded, loadLife } from "@/lib/db/life";
import { createClient } from "@/lib/db/server";

export const dynamic = "force-dynamic";

/** Settings → watch list. */
export default async function WatchedPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  await ensureSeeded(supabase, user.id);
  const life = await loadLife(supabase, user.id);
  const listId = life.keyToId.get("vault.classics");
  const titles: Title[] = (listId ? (life.tree.children.get(listId) ?? []) : []).map((n) => {
    const logged = life.inputs.totals.get(n.id)?.units ?? 0;
    const episodes = n.targetValue ?? 1;
    const done = Boolean(n.doneAt) || n.status === "done";
    return {
      id: n.id,
      title: n.title,
      kind: n.meta.kind === "series" || n.meta.kind === "animation" ? n.meta.kind : "movie",
      year: typeof n.meta.year === "number" ? n.meta.year : null,
      episodes,
      watched: done ? episodes : Math.min(episodes, Math.round((n.currentValue ?? 0) + logged)),
      logged: Math.round(logged),
      done,
    };
  });

  return (
    <>
      <BackToSettings />
      <PageHeader title="Watch list" />
      <p className="mb-8 max-w-[60ch] text-sec text-text-3">
        The silent films and serials worth knowing. Tick what you have seen; for a series you are partway through, type the episodes. From now on, log them from Today: “watched a chapter of Fantômas”.
      </p>
      <WatchList titles={titles} />
    </>
  );
}
