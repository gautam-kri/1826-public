import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";

import type { PGlite } from "@electric-sql/pglite";

import { DEMO_DAY } from "@/config/owner";
import { TIMEZONE } from "@/lib/constants";
import { DEMO_USER } from "@/lib/demo/user";
import { toStatement, Unsupported, type RestRequest, type Schema } from "@/lib/demo/rest";

/**
 * The demo's database: Postgres itself, compiled to WebAssembly (PGlite),
 * inside the dev server and in memory only. It runs the same migration and
 * seed as a real Supabase project, under the same row-level security, after a
 * few lines standing in for the parts of Supabase they lean on. Nothing here
 * opens a connection to anywhere. Stopping the server forgets everything.
 */

export type Role = "authenticated" | "service_role";

export interface DemoDatabase {
  pg: PGlite;
  schema: Schema;
}

/** What the migration expects to find in a Supabase project, and a clock on the demo's day (lib/clock.ts). */
const STAND_IN = `
create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid language sql stable
  as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to authenticated, service_role;
create schema storage;
create table storage.buckets (id text primary key, name text, public boolean);
create schema demo;
create function demo.now() returns timestamptz language sql stable
  as $$ select pg_catalog.now() + make_interval(days => date '${DEMO_DAY}' - (pg_catalog.now() at time zone '${TIMEZONE}')::date) $$;
grant usage on schema demo to authenticated, service_role;
alter database postgres set search_path = public, demo, pg_catalog;
set search_path = public, demo, pg_catalog;
set timezone = 'UTC';
`;

/** A fresh database with the schema, the seed and the demo's one user, and nothing else in it. */
export async function openDemoDatabase(root = process.cwd()): Promise<DemoDatabase> {
  const { PGlite } = await import("@electric-sql/pglite");
  const pg = new PGlite();
  await pg.exec(STAND_IN);
  await pg.exec(await readFile(path.join(root, "supabase/migrations/0001_init.sql"), "utf8"));
  await pg.exec(await readFile(path.join(root, "supabase/seed.sql"), "utf8"));
  // The seed's trigger gives the new user their settings, as it would for a real one.
  await pg.query("insert into auth.users (id, email) values ($1, $2)", [DEMO_USER.id, DEMO_USER.email]);

  const { rows } = await pg.query<{ t: string; c: string; type: string }>(
    `select c.relname as t, a.attname as c, format_type(a.atttypid, a.atttypmod) as type
     from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind in ('r', 'v') and a.attnum > 0 and not a.attisdropped`,
  );
  const schema: Schema = new Map();
  for (const row of rows) schema.set(row.t, (schema.get(row.t) ?? new Map<string, string>()).set(row.c, row.type));
  return { pg, schema };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(body === null ? null : typeof body === "string" ? body : JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });

const STATUS: Record<string, number> = { "23505": 409, "23503": 409, "42501": 403 };

/** Answers one request as Supabase would, as this role: the owner under row-level security, or the service role past it. */
export async function answer(db: DemoDatabase, role: Role, request: RestRequest, accept: string): Promise<Response> {
  let statement;
  try {
    statement = toStatement(db.schema, request);
  } catch (cause) {
    if (!(cause instanceof Unsupported)) throw cause;
    console.error(`The demo database does not support this: ${cause.message} (${request.method} ${request.table})`);
    return json(400, { code: "DEMO", message: `The demo database does not support ${cause.message}.`, details: null, hint: null });
  }

  try {
    const out = await db.pg.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [role === "authenticated" ? DEMO_USER.id : ""]);
      await tx.exec(`set local role ${role}`);
      const { rows } = await tx.query<{ out: string }>(statement.text, statement.params);
      return rows[0]?.out ?? null;
    });

    if (statement.gives === "nothing") return json(request.method === "POST" ? 201 : 204, null);
    if (statement.gives === "count") return json(200, null, { "content-range": `*/${out}` });
    if (!accept.includes("vnd.pgrst.object")) return json(request.method === "POST" ? 201 : 200, out ?? "[]");

    // .single(): exactly one row, bare.
    const rows = JSON.parse(out ?? "[]") as unknown[];
    if (rows.length === 1) return json(200, rows[0]);
    return json(406, { code: "PGRST116", message: "Cannot coerce the result to a single JSON object", details: `The result contains ${rows.length} rows`, hint: null });
  } catch (cause) {
    const error = cause as { code?: string; message?: string; detail?: string; hint?: string };
    return json(STATUS[error.code ?? ""] ?? 400, { code: error.code ?? "XX000", message: error.message ?? String(cause), details: error.detail ?? null, hint: error.hint ?? null });
  }
}

/** One database for the whole dev server: Next loads this module more than once, so it hangs on globalThis. */
const held = globalThis as typeof globalThis & { __demo1826?: Promise<DemoDatabase> };

export function demoDatabase(): Promise<DemoDatabase> {
  held.__demo1826 ??= (async () => {
    const db = await openDemoDatabase();
    const { tellStory } = await import("@/lib/demo/story");
    await tellStory(db);
    return db;
  })().catch((cause) => {
    // Tried again on the next request rather than failing for good.
    held.__demo1826 = undefined;
    throw cause;
  });
  return held.__demo1826;
}
