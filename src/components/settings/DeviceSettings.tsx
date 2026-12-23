"use client";

import { TIMEZONE } from "@/lib/constants";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { LOCALE } from "@/config/owner";
import { createDeviceKey, deleteDeviceKey } from "@/app/settings/device-actions";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/Confirm";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";

export interface DeviceKeyRow {
  id: string;
  kind: "laptop" | "phone" | "wallpaper";
  label: string;
  lastSeenAt: string | null;
}

/**
 * Links for screens outside the app: a wallpaper page with a key of its own,
 * shown once. Removing one stops its key.
 */
export function DeviceSettings({ devices, baseUrl }: { devices: DeviceKeyRow[]; baseUrl: string }) {
  const router = useRouter();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [pending, start] = useTransition();
  const [shown, setShown] = useState<string | null>(null);

  function make() {
    start(async () => {
      const result = await createDeviceKey({ kind: "wallpaper", label: "Wallpaper" });
      if (result.error || !result.key) {
        toast(result.error ?? "Could not make a key.", "danger");
        return;
      }
      setShown(result.key);
      router.refresh();
    });
  }

  const wallpaperUrl = shown ? `${baseUrl}/wallpaper?k=${shown}` : null;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sec text-text-2">
        A wallpaper link shows today as a picture: the sigil, or the bloom with the day&apos;s numbers. Each link has its own key.
      </p>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={pending} onClick={make}>
          New wallpaper link
        </Button>
      </div>

      {wallpaperUrl ? (
        <div className="rounded-box border border-border bg-surface p-4 text-sec text-text-2">
          <p>
            Use this address as a web wallpaper: in Lively Wallpaper on Windows (Add wallpaper → enter URL), or in a web
            live-wallpaper app on a phone. Keep it private: it shows your day.
          </p>
          <KeyBox value={wallpaperUrl} />
          <p className="mt-2 text-text-3">This is shown once. If you lose it, make a new one and remove the old device below.</p>
        </div>
      ) : null}

      {devices.length > 0 ? (
        <ul className="flex flex-col">
          {devices.map((d) => (
            <li key={d.id} className="flex items-center gap-3 border-t border-border py-2 first:border-t-0">
              <span className="label w-20 shrink-0">{d.kind}</span>
              <span className="min-w-0 flex-1 truncate text-sec text-text">{d.label}</span>
              <span className="text-sec text-text-3">
                {d.lastSeenAt
                  ? `seen ${new Date(d.lastSeenAt).toLocaleString(LOCALE, { timeZone: TIMEZONE, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false })}`
                  : "never seen"}
              </span>
              <Button
                size="sm"
                variant="danger"
                disabled={pending}
                onClick={async () => {
                  if (await confirm({ title: "Remove this device?", detail: `${d.label}: its key stops working at once.`, confirmLabel: "Remove" })) {
                    start(async () => {
                      const result = await deleteDeviceKey(d.id);
                      if (result.error) toast(result.error, "danger");
                      router.refresh();
                    });
                  }
                }}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function KeyBox({ value }: { value: string }) {
  const { toast } = useToast();
  return (
    <div className="mt-2 flex gap-2">
      <Input mono readOnly value={value} className="h-8 py-1 text-[12px]" onFocus={(e) => e.currentTarget.select()} />
      <Button
        size="sm"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            toast("Copied.");
          } catch {
            toast("Select it and copy.", "warn");
          }
        }}
      >
        Copy
      </Button>
    </div>
  );
}
