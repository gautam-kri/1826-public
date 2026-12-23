import type { Metadata } from "next";

import { nowMs as clockMs } from "@/lib/clock";
import { Wallpaper } from "@/components/wallpaper/Wallpaper";
import { deviceStatus, type DeviceStatus } from "@/lib/butler/status";
import { createAdminClient } from "@/lib/db/admin";
import { deviceFromKey } from "@/lib/devices";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "1826 wallpaper" };

/**
 * /wallpaper — the home screen as a wallpaper. Public: without a key it
 * shows only the countdown; `?k=` with a device key from /settings adds
 * today's list and the days in their colours. `?style=sigil` draws the lock
 * screen's sigil.
 */
export default async function WallpaperPage({ searchParams }: { searchParams: Promise<{ k?: string; style?: string }> }) {
  const { k, style } = await searchParams;
  const serverNowMs = clockMs();

  const device = await deviceFromKey(k ?? null);
  let status: DeviceStatus | null = null;
  if (device) {
    try {
      status = await deviceStatus(createAdminClient(), device.userId, new Date(serverNowMs));
    } catch {
      status = null;
    }
  }

  return <Wallpaper serverNowMs={serverNowMs} initial={status} deviceKey={device ? (k ?? null) : null} style={style === "sigil" ? "sigil" : "home"} />;
}
