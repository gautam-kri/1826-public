import { redirect } from "next/navigation";
import { after } from "next/server";

import { nowMs as clockMs } from "@/lib/clock";
import { TodayView } from "@/components/today/TodayView";
import { PageHeader } from "@/components/ui/PageHeader";
import { createAdminClient } from "@/lib/db/admin";
import { ensureDiet } from "@/lib/db/quote";
import { createClient } from "@/lib/db/server";
import { loadToday } from "@/lib/db/todayView";
import { localDay } from "@/lib/engine/dates";

export const dynamic = "force-dynamic";

/**
 * Today: the day's checklist, laid out so it can be done with a proper
 * night's sleep, each task obvious, each tick worth something.
 */
export default async function TodayPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const nowMs = clockMs();
  const day = localDay(new Date(nowMs));
  const data = await loadToday(supabase, user.id, day, nowMs);
  // Today's dishes from the canteen menu are written after the page is sent, if not yet
  // (with the service client: the request's cookies are gone by then).
  const userId = user.id;
  after(async () => {
    await ensureDiet(createAdminClient(), userId, day);
  });

  return (
    <>
      <PageHeader title="Today">
        <span className="num text-sec text-text-3">
          day {data.dayIndex} · {data.dayLabel}
        </span>
      </PageHeader>
      <TodayView data={data} />
    </>
  );
}
