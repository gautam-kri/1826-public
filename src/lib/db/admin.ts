import "server-only";

import { createClient as createSupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/db/types";
import { DEMO } from "@/lib/demo/flag";
import { requireEnv, supabaseUrl } from "@/lib/env";

/**
 * Service-role client. Bypasses RLS, so it is only used on the server, by code
 * that has worked out whose request it is and names that user in every query.
 */
export function createAdminClient() {
  if (process.env.NODE_ENV === "development" && DEMO) {
    // Required here, not imported above, so a production build drops the demo with the branch.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return (require("@/lib/demo/client") as typeof import("@/lib/demo/client")).demoClient("service_role");
  }

  return createSupabaseClient<Database>(supabaseUrl(), requireEnv("SUPABASE_SERVICE_ROLE_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}
