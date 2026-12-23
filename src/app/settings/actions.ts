"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { z } from "zod";

import { createClient } from "@/lib/db/server";

export interface ActionResult {
  error?: string;
}

const settingsSchema = z.object({
  quietStartMin: z.number().int().min(0).max(1440),
  quietEndMin: z.number().int().min(0).max(1440),
  morningReminderMin: z.number().int().min(0).max(1440),
});

/** Saves the notification times. */
export async function saveSettings(
  input: z.input<typeof settingsSchema>,
): Promise<ActionResult> {
  const parsed = settingsSchema.safeParse(input);
  if (!parsed.success) return { error: z.prettifyError(parsed.error) };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { error: "Not signed in." };

  const s = parsed.data;
  const { error } = await supabase
    .from("settings")
    .update({
      quiet_start_min: s.quietStartMin,
      quiet_end_min: s.quietEndMin,
      morning_reminder_min: s.morningReminderMin,
    })
    .eq("user_id", user.id);

  if (error) return { error: "Could not save the settings." };

  revalidatePath("/settings");
  revalidatePath("/now");
  return {};
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}

/** Forget one device's push subscription. */
export async function removeDevice(id: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(id).success) return { error: "Unknown device." };

  const supabase = await createClient();
  const { error } = await supabase.from("push_subscriptions").delete().eq("id", id);
  if (error) return { error: "Could not remove the device." };

  revalidatePath("/settings");
  return {};
}
