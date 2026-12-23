/**
 * Whether this is the demo: `npm run dev` with NEXT_PUBLIC_DEMO=1 (which
 * .env.development sets). It needs a development build, so no production build
 * can ever skip the sign-in: NODE_ENV is fixed when the app is built, and
 * there this is simply `false`.
 *
 * Written out in full because Next replaces each `process.env.X` in the
 * browser's code by its value only when it is spelled this way.
 */
export const DEMO = process.env.NODE_ENV === "development" && process.env.NEXT_PUBLIC_DEMO === "1";

/** Settings that point at a real service. The demo refuses to start beside them. */
export const REAL_BACKEND_VARS = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY"] as const;

/** Keys for services outside this computer. The demo never reads them (lib/env.ts). */
export const OUTSIDE_SERVICE_VARS = ["GEMINI_API_KEY", "ANTHROPIC_API_KEY", "ELEVENLABS_API_KEY", "NEXT_PUBLIC_VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY"] as const;

/** What is wrong with the demo's surroundings, or null. */
export function demoConflict(env: Record<string, string | undefined>): string | null {
  const set = REAL_BACKEND_VARS.filter((name) => env[name]);
  if (set.length === 0) return null;
  return `Demo mode is on (NEXT_PUBLIC_DEMO=1) but ${set.join(", ")} ${set.length === 1 ? "is" : "are"} set too. The demo never uses a real database: put NEXT_PUBLIC_DEMO=0 in .env.local to use yours, or remove those settings.`;
}
