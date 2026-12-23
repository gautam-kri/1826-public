import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { nowIso, nowMs as clockMs } from "@/lib/clock";
import { createAdminClient } from "@/lib/db/admin";

/**
 * Keys for the things that talk to 1826 without a browser session: the wallpaper
 * page, or an app of your own on a laptop or phone. Only a key's SHA-256 is stored; the key
 * itself is shown once, when it is made, and sent by the device as
 * `Authorization: Bearer <key>` (or `?k=` where a header cannot be set).
 */

export type DeviceKind = "laptop" | "phone" | "wallpaper";

export interface Device {
  id: string;
  userId: string;
  kind: DeviceKind;
  label: string;
}

const PREFIX = "k1826_";

/** A new key: 32 random bytes, URL-safe, with a prefix that says what it is. */
export function newDeviceKey(): string {
  return PREFIX + randomBytes(32).toString("base64url");
}

export function hashDeviceKey(key: string): string {
  return createHash("sha256").update(key.trim()).digest("hex");
}

/** The key a request carries, in the header, the query or a JSON body field. */
export function keyFromRequest(request: Request, body?: Record<string, unknown>): string | null {
  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  if (bearer?.startsWith(PREFIX)) return bearer;

  const url = new URL(request.url);
  const query = url.searchParams.get("k") ?? url.searchParams.get("token");
  if (query?.startsWith(PREFIX)) return query;

  const field = body?.key ?? body?.token;
  if (typeof field === "string" && field.startsWith(PREFIX)) return field;
  return null;
}

/** Whose device this is, or null. Marks it seen at most once a minute. */
export async function deviceFromRequest(
  request: Request,
  body?: Record<string, unknown>,
): Promise<Device | null> {
  return deviceFromKey(keyFromRequest(request, body));
}

/** The device a key belongs to, or null. */
export async function deviceFromKey(key: string | null | undefined): Promise<Device | null> {
  if (!key || !key.startsWith(PREFIX) || key.length < PREFIX.length + 32) return null;

  const admin = createAdminClient();
  const { data } = await admin
    .from("device_tokens")
    .select("id, user_id, kind, label, last_seen_at")
    .eq("token_hash", hashDeviceKey(key))
    .maybeSingle();
  if (!data) return null;

  const seen = data.last_seen_at ? Date.parse(data.last_seen_at) : 0;
  if (clockMs() - seen > 60_000) {
    await admin.from("device_tokens").update({ last_seen_at: nowIso() }).eq("id", data.id);
  }

  return { id: data.id, userId: data.user_id, kind: data.kind, label: data.label };
}
