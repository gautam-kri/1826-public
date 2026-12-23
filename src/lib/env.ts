/**
 * Environment access. Server-only secrets are read lazily so that importing a
 * module never throws; the error surfaces on the request that actually needs
 * the value, with a message that says what to do about it.
 */

import { DEMO, OUTSIDE_SERVICE_VARS } from "@/lib/demo/flag";

const BUILD_PLACEHOLDERS: Record<string, string> = {
  NEXT_PUBLIC_SUPABASE_URL: "https://placeholder.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "placeholder-anon-key",
  SUPABASE_SERVICE_ROLE_KEY: "placeholder-service-role-key",
};

function isBuildPhase(): boolean {
  return process.env.NEXT_PHASE === "phase-production-build";
}

/**
 * One setting. The demo reads no key for any outside service, even one that is
 * set for the whole computer, so it can neither call out nor spend anything.
 */
function read(name: string): string | undefined {
  if (DEMO && (OUTSIDE_SERVICE_VARS as readonly string[]).includes(name)) return undefined;
  return process.env[name];
}

export function requireEnv(name: string): string {
  const value = read(name);
  if (value && value.length > 0) return value;

  // `next build` must succeed on a machine that has no .env.local yet. Any
  // request that really needs the value still fails loudly at runtime.
  const placeholder = BUILD_PLACEHOLDERS[name];
  if (isBuildPhase() && placeholder) return placeholder;

  throw new Error(
    `Missing environment variable ${name}. Copy .env.example to .env.local and fill it in.`,
  );
}

export function optionalEnv(name: string): string | undefined {
  const value = read(name);
  return value && value.length > 0 ? value : undefined;
}

/**
 * The Supabase dashboard shows the project URL next to the REST endpoint, and
 * copying the wrong one gives every auth call a 404 that reads like a bad
 * password. Trim the path back to the origin so either copy works.
 */
function normaliseSupabaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "").replace(/\/auth\/v1$/, "");
}

/** Public Supabase config. Safe to read in the browser. */
export const supabaseUrl = () =>
  normaliseSupabaseUrl(
    process.env.NEXT_PUBLIC_SUPABASE_URL || BUILD_PLACEHOLDERS.NEXT_PUBLIC_SUPABASE_URL,
  );

export const supabaseAnonKey = () =>
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || BUILD_PLACEHOLDERS.NEXT_PUBLIC_SUPABASE_ANON_KEY;
