import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: defaultCache,
  fallbacks: {
    entries: [
      {
        url: "/offline",
        matcher({ request }) {
          return request.destination === "document";
        },
      },
    ],
  },
});

serwist.addEventListeners();

/**
 * Web Push. The server sends `{title, body, url, tag?, silent?, actions?,
 * data?, butler?}`; a click opens `url`, reusing an already-open 1826 window
 * when there is one. A notification with an existing tag replaces that one
 * without alerting again.
 *
 * Buttons answer without opening the app: "Went" / "Skipped" after a class
 * records attendance. The request carries the session cookie like any same-origin fetch; if it
 * is refused (signed out, offline) the app opens at the notification's page so
 * it can be done there.
 */
interface PushPayload {
  title?: string;
  body?: string;
  url?: string;
  tag?: string;
  silent?: boolean;
  actions?: Array<{ action: string; title: string }>;
  data?: Record<string, unknown>;
  butler?: boolean;
}

interface NotificationData {
  url: string;
  attendance?: { course: string; day: string; startMin: number };
}

self.addEventListener("push", (event) => {
  if (!event.data) return;

  let payload: PushPayload = {};
  try {
    payload = event.data.json() as PushPayload;
  } catch {
    payload = { title: "1826", body: event.data.text() };
  }

  const url = payload.url ?? "/now";
  const data: NotificationData = { ...(payload.data ?? {}), url };

  event.waitUntil(
    self.registration.showNotification(payload.title ?? "1826", {
      body: payload.body ?? "",
      icon: "/icons/rosette-192.png",
      badge: "/icons/rosette-badge-96.png",
      tag: payload.tag ?? url,
      silent: payload.silent ?? false,
      data,
      ...(payload.actions && payload.actions.length > 0 ? { actions: payload.actions.slice(0, 2) } : {}),
    } as NotificationOptions),
  );
});

async function openApp(url: string): Promise<void> {
  const target = new URL(url, self.location.origin);
  const clientList = await self.clients.matchAll({ type: "window", includeUncontrolled: true });

  for (const client of clientList) {
    if (new URL(client.url).origin === target.origin && "focus" in client) {
      await client.focus();
      await client.navigate(target.href);
      return;
    }
  }

  await self.clients.openWindow(target.href);
}

/** Posts a button's answer; true when the server took it. */
async function answer(path: string, body: unknown): Promise<boolean> {
  try {
    const response = await fetch(path, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return response.ok;
  } catch {
    return false;
  }
}

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const data = (event.notification.data ?? { url: "/now" }) as NotificationData;
  const action = event.action;

  event.waitUntil(
    (async () => {
      if (action && data.attendance) {
        const ok = await answer("/api/attendance", { ...data.attendance, attended: action === "attended" });
        if (ok) return;
      }
      await openApp(data.url ?? "/now");
    })(),
  );
});
