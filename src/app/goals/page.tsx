import Link from "next/link";
import { redirect } from "next/navigation";

import { nowMs as clockMs } from "@/lib/clock";
import { Billboard } from "@/components/goals/Billboard";
import { PageHeader } from "@/components/ui/PageHeader";
import { billboard } from "@/lib/db/goalsView";
import { ensureSeeded, loadLife } from "@/lib/db/life";
import { createClient } from "@/lib/db/server";

export const dynamic = "force-dynamic";

/** The Goals tab: every goal and how far along it is. Display only; edit in Settings. */
export default async function GoalsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  await ensureSeeded(supabase, user.id);
  const life = await loadLife(supabase, user.id);

  return (
    <>
      <PageHeader title="Goals">
        <Link href="/settings/goals" className="text-sec text-text-3 hover:text-text-2">
          Add or edit goals
        </Link>
      </PageHeader>
      <Billboard goals={billboard(life, clockMs())} />
    </>
  );
}
