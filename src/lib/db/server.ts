import { cookies } from "next/headers";

import { createServerClient } from "@supabase/ssr";

import type { Database } from "@/lib/db/types";
import { DEMO } from "@/lib/demo/flag";
import { supabaseAnonKey, supabaseUrl } from "@/lib/env";

/**
 * Supabase client for Server Components, Server Actions and Route Handlers.
 * Always create a fresh one per request; never hoist it to module scope.
 */
export async function createClient() {
  // Spelled out, and imported here, so a production build drops the branch and the demo with it.
  if (process.env.NODE_ENV === "development" && DEMO) return (await import("@/lib/demo/client")).signedInDemoClient();

  const cookieStore = await cookies();

  return createServerClient<Database>(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component, which may not write cookies. The
          // middleware refreshes the session, so this is safe to ignore.
        }
      },
    },
  });
}

/**
 * The signed-in user, or null, from the verified session token. No request to
 * the auth server: the signature is checked locally against the project's key.
 */
export async function getUser(): Promise<{ id: string; email: string | null } | null> {
  if (process.env.NODE_ENV === "development" && DEMO) return (await import("@/lib/demo/user")).DEMO_USER;

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims?.sub) return null;
  return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : null };
}
