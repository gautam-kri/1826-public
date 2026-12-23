"use client";

import { useEffect, useState } from "react";

import { nowMs as clockMs } from "@/lib/clock";
import { Bloom } from "@/components/wallpaper/Bloom";
import { Sigil } from "@/components/wallpaper/Sigil";
import type { DeviceStatus } from "@/lib/butler/status";

/**
 * The home screen as a wallpaper: for Lively Wallpaper on Windows,
 * a live-wallpaper app, or any screen left on. No chrome, nothing to tap. The
 * bloom (components/wallpaper/Bloom.tsx), for keeping going; `style: "sigil"`
 * draws the lock screen's sigil, for the fear of time running out. Without a
 * key it shows only what the constants know; with one, the day as well,
 * refreshed every minute.
 */
export function Wallpaper({
  serverNowMs,
  initial,
  deviceKey,
  style,
}: {
  serverNowMs: number;
  initial: DeviceStatus | null;
  deviceKey: string | null;
  style: "home" | "sigil";
}) {
  const [nowMs, setNowMs] = useState(serverNowMs);
  const [status, setStatus] = useState<DeviceStatus | null>(initial);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(clockMs()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!deviceKey) return;
    let stopped = false;
    const refresh = async () => {
      try {
        const response = await fetch(`/api/device/status?k=${encodeURIComponent(deviceKey)}`, { cache: "no-store" });
        if (!response.ok || stopped) return;
        setStatus((await response.json()) as DeviceStatus);
      } catch {
        // Offline: the clock keeps going on its own.
      }
    };
    const id = window.setInterval(refresh, 60_000);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
  }, [deviceKey]);

  if (style === "sigil") {
    return (
      <main className="fixed inset-0 grid place-items-center overflow-hidden bg-bg select-none" style={{ padding: "6vmin" }}>
        <div style={{ width: "min(100%, 84vh)", aspectRatio: "1000 / 1180" }}>
          <Sigil nowMs={nowMs} codes={status?.codes ?? null} />
        </div>
      </main>
    );
  }

  return (
    <main className="fixed inset-0 grid place-items-center overflow-hidden bg-bg select-none" style={{ padding: "4vmin" }}>
      <div style={{ width: "min(100%, 62vh)", aspectRatio: "1000 / 1500" }}>
        <Bloom nowMs={nowMs} status={status} />
      </div>
    </main>
  );
}
