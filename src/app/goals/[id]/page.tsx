import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { nowMs as clockMs } from "@/lib/clock";
import { GoalDetail } from "@/components/goals/GoalDetail";
import { goalCard } from "@/lib/db/goalsView";
import { loadLife } from "@/lib/db/life";
import { createClient } from "@/lib/db/server";
import { readSessions } from "@/lib/db/today";
import { ancestry } from "@/lib/engine/goals";

export const dynamic = "force-dynamic";

/** One goal: its bar, its parts, what is on the timeline for it, and what was done lately. */
export default async function GoalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const life = await loadLife(supabase, user.id);
  const node = life.tree.byId.get(id);
  if (!node) notFound();

  const chain = ancestry(life.tree, id).reverse();
  const subtree = new Set<string>([id]);
  const stack = [id];
  while (stack.length) {
    const cur = stack.pop()!;
    for (const k of life.tree.children.get(cur) ?? []) {
      subtree.add(k.id);
      stack.push(k.id);
    }
  }

  const [{ data: campaigns }, { data: recent }] = await Promise.all([
    supabase.from("campaigns").select("*").eq("user_id", user.id).eq("status", "active"),
    supabase
      .from("day_tasks")
      .select("id, day, title, minutes, goal_id")
      .eq("user_id", user.id)
      .in("goal_id", [...subtree].slice(0, 300))
      .not("done_at", "is", null)
      .order("day", { ascending: false })
      .limit(12),
  ]);

  const onTimeline = (campaigns ?? [])
    .filter((c) => subtree.has(c.goal_id))
    .map((c) => {
      const sessions = readSessions(c.sessions);
      return {
        id: c.id,
        title: c.title,
        start: c.start_date,
        end: c.end_date,
        session: Math.min(c.next_index + 1, sessions.length),
        of: sessions.length,
        goal: life.tree.byId.get(c.goal_id)?.title ?? "",
      };
    });

  return (
    <>
      <nav className="mb-4 flex flex-wrap items-center gap-2 text-sec text-text-3" aria-label="Where this goal sits">
        <Link href="/goals" className="hover:text-text-2">
          Goals
        </Link>
        {chain.slice(0, -1).map((n) => (
          <span key={n.id} className="flex items-center gap-2">
            <span aria-hidden="true">/</span>
            <Link href={`/goals/${n.id}`} className="hover:text-text-2">
              {n.title}
            </Link>
          </span>
        ))}
      </nav>
      <GoalDetail
        // Every part down to the elementary ones; the watch list stays one level, as a list.
        goal={goalCard(life, node, node.key === "vault.classics" ? 1 : 12, clockMs())}
        campaigns={onTimeline}
        recent={(recent ?? []).map((r) => ({ id: r.id, day: r.day, title: r.title, minutes: r.minutes }))}
      />
    </>
  );
}
