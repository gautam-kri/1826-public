"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { removeDevice } from "@/app/settings/actions";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/Confirm";
import { useToast } from "@/components/ui/Toast";

export interface Device {
  id: string;
  label: string;
  createdAt: string | null;
}

/** VAPID keys travel as base64url; PushManager wants raw bytes. */
function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), "=");
  const normalised = padded.replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(normalised);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** A short name for whatever this browser is, so the device list is readable. */
function describeDevice(): string {
  const ua = navigator.userAgent;
  const platform = /Android/i.test(ua)
    ? "Android"
    : /iPhone|iPad|iPod/i.test(ua)
      ? "iOS"
      : /Windows/i.test(ua)
        ? "Windows"
        : /Mac/i.test(ua)
          ? "Mac"
          : "Device";

  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Chrome\//.test(ua)
      ? "Chrome"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Safari\//.test(ua)
          ? "Safari"
          : "browser";

  return `${platform} ${browser}`;
}

export function NotificationSettings({
  devices,
  vapidPublicKey,
}: {
  devices: Device[];
  vapidPublicKey: string;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { toast } = useToast();
  const confirm = useConfirm();
  const router = useRouter();

  async function enable() {
    setBusy(true);
    setMessage(null);

    try {
      if (!vapidPublicKey) {
        setMessage("NEXT_PUBLIC_VAPID_PUBLIC_KEY is not set on this deployment.");
        return;
      }

      if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
        setMessage("This browser cannot do web push.");
        return;
      }

      // The service worker is disabled in development, and without one there
      // is nothing to attach a subscription to.
      const registration = await navigator.serviceWorker.getRegistration();
      if (!registration) {
        setMessage(
          "No service worker is registered here. Push works on the deployed site, not on a dev server.",
        );
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setMessage("Notifications are blocked for this site. Allow them in the browser settings.");
        return;
      }

      const subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey) as BufferSource,
      });

      const json = subscription.toJSON() as {
        endpoint?: string;
        keys?: { p256dh?: string; auth?: string };
      };

      const response = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: json.keys,
          deviceLabel: describeDevice(),
        }),
      });

      if (!response.ok) {
        const payload = await response.json().catch(() => ({}));
        setMessage(payload.error ?? "Could not save the subscription.");
        return;
      }

      toast("Notifications enabled on this device.");
      router.refresh();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Could not enable notifications.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mb-10">
      <p className="label mb-3">notifications</p>

      <Button variant="primary" size="sm" onClick={enable} disabled={busy}>
        {busy ? "Enabling" : "Enable notifications on this device"}
      </Button>

      {message ? <p className="mt-3 text-sec text-c-warn">{message}</p> : null}

      <div className="mt-5">
        <p className="label mb-2">devices</p>
        {devices.length === 0 ? (
          <p className="text-sec text-text-3">No device is subscribed yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {devices.map((device) => (
              <li
                key={device.id}
                className="flex items-center justify-between gap-3 rounded-box border border-border bg-surface px-3 py-2"
              >
                <span className="text-sec text-text-2">{device.label}</span>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={pending}
                  onClick={async () => {
                    const ok = await confirm({
                      title: "Remove this device?",
                      detail: `${device.label} will stop getting notifications until you enable them there again.`,
                      confirmLabel: "Remove",
                    });
                    if (!ok) return;
                    start(async () => {
                      const result = await removeDevice(device.id);
                      if (result.error) {
                        toast(result.error, "danger");
                        return;
                      }
                      router.refresh();
                    });
                  }}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
