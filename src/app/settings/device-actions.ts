"use server";

import { revalidatePath } from "next/cache";

import { z } from "zod";

import { createClient } from "@/lib/db/server";
import { hashDeviceKey, newDeviceKey } from "@/lib/devices";

/**
 * Keys for the wallpaper page, or an app of your own on a laptop or phone. A key
 * is shown once, when it is made; only its hash is kept. Removing a device
 * stops its key at once.
 */

export interface DeviceKeyResult {
  error?: string;
  key?: string;
}

const schema = z.object({
  kind: z.enum(["laptop", "phone", "wallpaper"]),
  label: z.string().trim().min(1).max(60),
});

export async function createDeviceKey(input: z.input<typeof schema>): Promise<DeviceKeyResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not signed in." };

  const key = newDeviceKey();
  const { error } = await supabase.from("device_tokens").insert({
    user_id: user.id,
    kind: parsed.data.kind,
    label: parsed.data.label,
    token_hash: hashDeviceKey(key),
  });
  if (error) return { error: "Could not make a key. If this keeps happening, run npm run db:push." };

  revalidatePath("/settings");
  return { key };
}

export async function deleteDeviceKey(id: string): Promise<{ error?: string }> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown device." };
  const supabase = await createClient();
  const { error } = await supabase.from("device_tokens").delete().eq("id", id);
  if (error) return { error: "Could not remove it." };
  revalidatePath("/settings");
  return {};
}
