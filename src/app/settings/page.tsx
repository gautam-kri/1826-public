import { headers } from "next/headers";

import { DEMO } from "@/lib/demo/flag";
import { optionalEnv } from "@/lib/env";
import { signOut } from "@/app/settings/actions";
import { InstallStatus } from "@/components/settings/InstallStatus";
import { NotificationSettings, type Device } from "@/components/settings/NotificationSettings";
import { PlanLinks } from "@/components/settings/PlanLinks";
import { ReminderSettings } from "@/components/settings/ReminderSettings";
import { DeviceSettings, type DeviceKeyRow } from "@/components/settings/DeviceSettings";
import { Button, buttonClass } from "@/components/ui/Button";
import { PageHeader } from "@/components/ui/PageHeader";
import { createClient, getUser } from "@/lib/db/server";
import { ensureSettings, SETTINGS_DEFAULTS } from "@/lib/db/settings";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const user = await getUser();

  // The seed's auth.users trigger should have made this row. If it did not,
  // make it now rather than letting every page read hard-coded defaults.
  const settings = await ensureSettings();

  const supabase = await createClient();
  const [{ data: subscriptions }, requestHeaders, { data: deviceRows }] = await Promise.all([
    supabase.from("push_subscriptions").select("id, device_label, created_at").order("created_at"),
    headers(),
    supabase.from("device_tokens").select("id, kind, label, last_seen_at").order("created_at"),
  ]);

  const host = requestHeaders.get("x-forwarded-host") ?? requestHeaders.get("host") ?? "localhost:3100";
  const proto = requestHeaders.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  const baseUrl = `${proto}://${host}`;

  const devices: Device[] = (subscriptions ?? []).map((s) => ({
    id: s.id,
    label: s.device_label ?? "Device",
    createdAt: s.created_at,
  }));

  return (
    <>
      <PageHeader title="Settings" />

      <PlanLinks />

      <ReminderSettings
        initial={{
          quietStartMin: settings?.quiet_start_min ?? SETTINGS_DEFAULTS.quiet_start_min,
          quietEndMin: settings?.quiet_end_min ?? SETTINGS_DEFAULTS.quiet_end_min,
          morningReminderMin:
            settings?.morning_reminder_min ?? SETTINGS_DEFAULTS.morning_reminder_min,
        }}
      />

      <NotificationSettings
        devices={devices}
        vapidPublicKey={optionalEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY") ?? ""}
      />

      <section className="mb-10">
        <p className="label mb-3">app</p>
        <InstallStatus />
      </section>

      <section id="devices" className="mb-10 scroll-mt-8">
        <p className="label mb-3">wallpaper links</p>
        <DeviceSettings
          devices={(deviceRows ?? []).map(
            (d): DeviceKeyRow => ({ id: d.id, kind: d.kind, label: d.label, lastSeenAt: d.last_seen_at }),
          )}
          baseUrl={baseUrl}
        />
      </section>

      <section className="mb-10">
        <p className="label mb-3">data</p>
        <a href="/api/export" download className={buttonClass("ghost", "sm")}>
          Export everything as JSON
        </a>
        <p className="mt-2 text-sec text-text-3">
          Every row you own, in one file. Device keys are left out: they are
          credentials, not records.
        </p>
      </section>

      <section>
        <p className="label mb-3">account</p>
        <p className="mb-4 text-sec text-text-2">{user?.email ?? "not signed in"}</p>
        {DEMO ? (
          <p className="text-sec text-text-3">
            The demo skips signing in. With your own Supabase project, the login page guards every page.
          </p>
        ) : (
          <form action={signOut}>
            <Button type="submit" size="sm">
              Sign out
            </Button>
          </form>
        )}
      </section>
    </>
  );
}
