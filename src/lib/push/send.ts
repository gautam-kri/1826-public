import "server-only";

import webpush, { WebPushError } from "web-push";

import { requireEnv } from "@/lib/env";

/**
 * Web Push. VAPID keys stay on the server; the browser only ever sees the
 * public one, through NEXT_PUBLIC_VAPID_PUBLIC_KEY.
 */

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  /** A notification with the same tag replaces the previous one. Defaults to `url`. */
  tag?: string;
  /** No sound or vibration. */
  silent?: boolean;
  /** Buttons on the notification; a press is handled by the service worker. */
  actions?: Array<{ action: string; title: string }>;
  /** Anything the service worker needs to act on a button. */
  data?: Record<string, unknown>;
  /** Butler said it: the notification opens its line, with the orb. */
  butler?: boolean;
}

/** Delivery hints for the push service (RFC 8030). */
export interface PushOptions {
  /** Seconds the push service may hold an undelivered message. */
  TTL?: number;
  urgency?: "very-low" | "low" | "normal" | "high";
  /** An undelivered message with the same topic is replaced, not queued. */
  topic?: string;
}

export interface PushTarget {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushResult {
  sent: number;
  failed: number;
  /** Subscription ids the push service has retired. Delete these. */
  gone: string[];
}

let configured = false;

function configure() {
  if (configured) return;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:owner@example.com",
    requireEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY"),
    requireEnv("VAPID_PRIVATE_KEY"),
  );
  configured = true;
}

/**
 * Sends one payload to every device. A device that has unsubscribed comes back
 * as 404 or 410; those ids are returned so the caller can forget them rather
 * than retrying forever.
 */
export async function sendPush(
  targets: PushTarget[],
  payload: PushPayload,
  options: PushOptions = {},
): Promise<PushResult> {
  if (targets.length === 0) return { sent: 0, failed: 0, gone: [] };

  configure();

  const body = JSON.stringify(payload);
  const result: PushResult = { sent: 0, failed: 0, gone: [] };

  await Promise.all(
    targets.map(async (target) => {
      try {
        await webpush.sendNotification(
          { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
          body,
          options,
        );
        result.sent += 1;
      } catch (cause) {
        if (cause instanceof WebPushError && (cause.statusCode === 404 || cause.statusCode === 410)) {
          result.gone.push(target.id);
          return;
        }
        result.failed += 1;
        console.error("push failed", target.endpoint.slice(0, 60), cause);
      }
    }),
  );

  return result;
}
