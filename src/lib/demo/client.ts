import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/lib/db/types";
import type { DemoDatabase, Role } from "@/lib/demo/database";
import { DEMO, demoConflict } from "@/lib/demo/flag";
import { DEMO_USER } from "@/lib/demo/user";

/**
 * supabase-js, wired to the demo's database instead of a server: its `fetch`
 * never leaves the process, and its address does not exist.
 */

const ADDRESS = "http://demo.invalid";

export function clientOn(open: () => Promise<DemoDatabase>, role: Role): SupabaseClient<Database> {
  const inProcess: typeof fetch = async (input, init) => {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const table = /^\/rest\/v1\/(\w+)$/.exec(url.pathname)?.[1];
    if (url.origin !== ADDRESS || !table) {
      return new Response(JSON.stringify({ message: `The demo has no ${url.pathname}.` }), { status: 404, headers: { "content-type": "application/json" } });
    }
    const [{ answer }, db, text] = await Promise.all([import("@/lib/demo/database"), open(), request.text()]);
    return answer(
      db,
      role,
      { method: request.method, table, query: url.searchParams, prefer: request.headers.get("prefer") ?? "", body: text ? JSON.parse(text) : null },
      request.headers.get("accept") ?? "",
    );
  };
  return createClient<Database>(ADDRESS, "demo", {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: inProcess },
  });
}

/** The demo's client. Throws anywhere but in the demo, so nothing else can be let in through it. */
export function demoClient(role: Role): SupabaseClient<Database> {
  if (!DEMO) throw new Error("The demo's database was asked for outside the demo.");
  const conflict = demoConflict(process.env);
  if (conflict) throw new Error(conflict);
  return clientOn(async () => (await import("@/lib/demo/database")).demoDatabase(), role);
}

/** The demo's own client with its made-up person already signed in. */
export function signedInDemoClient(): SupabaseClient<Database> {
  const client = demoClient("authenticated");
  const user = { ...DEMO_USER, app_metadata: {}, user_metadata: {}, aud: "authenticated", created_at: "2025-01-06T00:00:00Z" };
  client.auth.getUser = async () => ({ data: { user }, error: null });
  client.auth.signOut = async () => ({ error: null });
  return client;
}
