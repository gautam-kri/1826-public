import "server-only";

import type { createAdminClient } from "@/lib/db/admin";
import { sendPush, type PushOptions, type PushPayload, type PushResult } from "@/lib/push/send";

type Admin = ReturnType<typeof createAdminClient>;

/**
 * Sends one payload to every device the owner has subscribed, and forgets the
 * ones the push service has retired.
 */
export async function pushToOwner(
  admin: Admin,
  userId: string,
  payload: PushPayload,
  options: PushOptions = {},
): Promise<PushResult> {
  const { data: subs } = await admin
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("user_id", userId);

  const result = await sendPush(subs ?? [], payload, options);
  if (result.gone.length > 0) await admin.from("push_subscriptions").delete().in("id", result.gone);
  return result;
}
