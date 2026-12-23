import "server-only";

import { createClient } from "@/lib/db/server";
import { deviceFromRequest, type DeviceKind } from "@/lib/devices";

/**
 * Who is talking to Butler: the signed-in app (session cookie) or one of his
 * devices (a device key). Butler's routes accept either.
 */
export async function butlerCaller(
  request: Request,
  body?: Record<string, unknown>,
): Promise<{ userId: string; via: "app" | DeviceKind } | null> {
  const device = await deviceFromRequest(request, body);
  if (device) return { userId: device.userId, via: device.kind };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user ? { userId: user.id, via: "app" } : null;
}
