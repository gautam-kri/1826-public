import { BUTLER_CAP, CURRENCY } from "@/config/owner";
import { butlerRecent } from "@/app/butler/actions";
import { ButlerChat } from "@/components/butler/ButlerChat";
import { ButlerSettings, ClearConversation, MemoryList, Timetable, type ClassRow, type MemoryRow } from "@/components/butler/ButlerPanels";
import { PageHeader } from "@/components/ui/PageHeader";
import { claudeAvailable, PER_USD } from "@/lib/ai/claude";
import { createClient } from "@/lib/db/server";
import { attendanceSummary } from "@/lib/engine/classes";
import { localDay, localMidnight, monthStart } from "@/lib/engine/dates";

export const dynamic = "force-dynamic";

/**
 * Butler's own page: the whole conversation, what it remembers, the
 * class timetable it reminds from, and how much it costs.
 */
export default async function ButlerPage({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const { m } = await searchParams;
  const supabase = await createClient();
  const today = localDay();

  const [messages, memoriesRes, classesRes, attendanceRes, settingsRes, usageRes] = await Promise.all([
    butlerRecent(80),
    supabase.from("butler_memories").select("id, kind, content, pinned").order("pinned", { ascending: false }).order("created_at", { ascending: false }),
    supabase.from("classes").select("*"),
    supabase.from("attendance").select("course, attended"),
    supabase.from("settings").select("*").maybeSingle(),
    supabase.from("butler_usage").select("cost_usd, provider").gte("at", localMidnight(monthStart(today)).toISOString()),
  ]);

  const settings = settingsRes.data;
  const classes: ClassRow[] = (classesRes.data ?? []).map((c) => ({
    id: c.id,
    course: c.course,
    title: c.title,
    room: c.room,
    weekday: c.weekday,
    startMin: c.start_min,
    endMin: c.end_min,
  }));
  const minPct = settings?.attendance_min_pct ?? 75;
  const courses = [...new Set(classes.map((c) => c.course))];
  const attendance = courses
    .map((course) => {
      const rows = (attendanceRes.data ?? []).filter((r) => r.course === course);
      return attendanceSummary(course, rows.filter((r) => r.attended).length, rows.length, minPct);
    })
    .filter((a) => a.held > 0);

  const spentUsd = (usageRes.data ?? [])
    .filter((u) => u.provider === "anthropic")
    .reduce((sum, u) => sum + Number(u.cost_usd), 0);
  const voiceUsd = (usageRes.data ?? []).filter((u) => u.provider === "elevenlabs").reduce((sum, u) => sum + Number(u.cost_usd), 0);


  return (
    <>
      <PageHeader title="Butler" />

      <section className="mb-3 rounded-box border border-border bg-surface">
        <ButlerChat initial={messages} speakId={m ?? null} />
      </section>
      <div className="mb-12 flex justify-end">
        <ClearConversation />
      </div>

      <div className="mb-12">
        <MemoryList memories={(memoriesRes.data ?? []) as MemoryRow[]} />
      </div>

      <div className="mb-12">
        <Timetable classes={classes} attendance={attendance} minPct={minPct} />
      </div>

      <div className="mb-12">
        <ButlerSettings
          initial={{
            enabled: settings?.butler_enabled ?? true,
            nudgesPerDay: settings?.butler_nudges_per_day ?? 12,
            cap: Number(settings?.butler_cap ?? BUTLER_CAP),
            voice: settings?.butler_voice ?? true,
            attendanceMinPct: minPct,
          }}
          spent={spentUsd * PER_USD}
          claude={claudeAvailable()}
        />
        {voiceUsd > 0 ? (
          <p className="mt-2 text-sec text-text-3">
            Voice this month: about <span className="num">{CURRENCY.symbol}{(voiceUsd * PER_USD).toFixed(2)}</span> of ElevenLabs credit.
          </p>
        ) : null}
      </div>
    </>
  );
}
