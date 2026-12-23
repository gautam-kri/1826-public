"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import type { AuthError } from "@supabase/supabase-js";
import { z } from "zod";

import { createClient } from "@/lib/db/server";

/**
 * Say what actually went wrong. A single user debugging their own deployment
 * needs the cause, not a polite shrug.
 */
function describe(error: AuthError): string {
  switch (error.code) {
    case "invalid_credentials":
      return "Those details did not work.";
    case "email_not_confirmed":
      return "That account is not confirmed. In the Supabase dashboard open Authentication, then Users, and confirm it.";
    case "over_request_rate_limit":
      return "Too many attempts. Wait a minute and try again.";
    case "user_not_found":
      return "No account with that email. Create it in the Supabase dashboard under Authentication, then Users.";
    default:
      break;
  }

  // A 404 here almost always means the URL carries a path it should not.
  if (error.status === 404) {
    return "Supabase returned 404 for the sign-in endpoint. NEXT_PUBLIC_SUPABASE_URL should be the project URL with no path after the domain.";
  }

  return error.message;
}

const credentials = z.object({
  email: z.email(),
  password: z.string().min(1),
});

export interface LoginState {
  error: string | null;
}

/** Only route in the app that creates a session. */
export async function signIn(_previous: LoginState, formData: FormData): Promise<LoginState> {
  const parsed = credentials.safeParse({
    email: String(formData.get("email") ?? "").trim(),
    password: String(formData.get("password") ?? ""),
  });

  if (!parsed.success) {
    return { error: "Enter an email address and a password." };
  }

  const supabase = await createClient();

  let error: AuthError | null = null;
  try {
    ({ error } = await supabase.auth.signInWithPassword(parsed.data));
  } catch {
    // Thrown rather than returned when the host itself is unreachable.
    return {
      error:
        "Could not reach Supabase. Check NEXT_PUBLIC_SUPABASE_URL in .env.local — it must be the project URL with no path after the domain.",
    };
  }

  if (error) {
    return { error: describe(error) };
  }

  const next = String(formData.get("next") ?? "").trim();
  const destination = next.startsWith("/") && !next.startsWith("//") ? next : "/now";

  revalidatePath("/", "layout");
  redirect(destination);
}
