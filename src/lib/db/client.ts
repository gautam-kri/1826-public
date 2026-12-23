"use client";

import { createBrowserClient } from "@supabase/ssr";

import type { Database } from "@/lib/db/types";
import { supabaseAnonKey, supabaseUrl } from "@/lib/env";

/**
 * Browser Supabase client. Call this inside a component or effect, never at
 * module scope, so prerendering never touches it.
 */
export function createClient() {
  return createBrowserClient<Database>(supabaseUrl(), supabaseAnonKey());
}
