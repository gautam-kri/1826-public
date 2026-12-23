import { redirect } from "next/navigation";

import { CampaignList, type CampaignRow } from "@/components/settings/CampaignList";
import { DayShape } from "@/components/settings/DayShape";
import { CanteenMenu } from "@/components/settings/CanteenMenu";
import { BackToSettings } from "@/components/settings/PlanLinks";
import { PageHeader } from "@/components/ui/PageHeader";
import { createClient } from "@/lib/db/server";
import { readSessions } from "@/lib/db/today";

export const dynamic = "force-dynamic";

type Meals = { breakfast: string[]; lunch: string[]; snacks: string[]; dinner: string[] };

function readMenu(v: unknown): Record<string, Meals> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Record<string, Meals> = {};
  for (const [day, meals] of Object.entries(v as Record<string, unknown>)) {
    if (!/^[1-7]$/.test(day) || !meals || typeof meals !== "object") continue;
    const m = meals as Record<string, unknown>;
    const list = (x: unknown) => (Array.isArray(x) ? x.filter((d): d is string => typeof d === "string") : []);
    out[day] = { breakfast: list(m.breakfast), lunch: list(m.lunch), snacks: list(m.snacks), dinner: list(m.dinner) };
  }
  return Object.keys(out).length > 0 ? out : null;
}

/** Settings → the day: its shape, the canteen menu, and the goals on the timeline. */
export default async function DaySettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: settings }, { data: menuRow }, { data: campaigns }, { data: goals }] = await Promise.all([
    supabase.from("settings").select("*").eq("user_id", user.id).maybeSingle(),
    supabase.from("canteen_menus").select("menu, file_name").eq("user_id", user.id).maybeSingle(),
    supabase.from("campaigns").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
    supabase.from("life_goals").select("id, title").eq("user_id", user.id),
  ]);

  const titleOf = new Map((goals ?? []).map((g) => [g.id, g.title]));
  const menu = readMenu(menuRow?.menu);
  const rows: CampaignRow[] = (campaigns ?? []).map((c) => ({
    id: c.id,
    title: c.title,
    goalId: c.goal_id,
    goal: titleOf.get(c.goal_id) ?? "",
    start: c.start_date,
    end: c.end_date,
    done: c.next_index,
    of: readSessions(c.sessions).length,
    minutes: c.minutes,
    status: c.status,
  }));

  return (
    <>
      <BackToSettings />
      <PageHeader title="Day, diet and timeline" />

      <section className="mb-12">
        <p className="label mb-3">the day</p>
        <DayShape
          initial={{
            wakeMin: settings?.wake_min ?? 390,
            sleepMin: settings?.sleep_min ?? 1350,
            kcalTarget: settings?.kcal_target ?? 2300,
            soundOn: settings?.sound_on ?? true,
            useCanteenMenu: settings?.use_canteen_menu ?? false,
            hasMenu: menu !== null,
          }}
        />
      </section>

      <section className="mb-12">
        <p className="label mb-3">canteen menu</p>
        <CanteenMenu current={menu} fileName={menuRow?.file_name ?? null} />
      </section>

      <section className="mb-12">
        <p className="label mb-3">on the timeline</p>
        <CampaignList rows={rows} />
      </section>
    </>
  );
}
