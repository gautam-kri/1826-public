import { NextResponse, type NextRequest } from "next/server";

import { createServerClient } from "@supabase/ssr";

import type { Database } from "@/lib/db/types";
import { DEMO } from "@/lib/demo/flag";
import { supabaseAnonKey, supabaseUrl } from "@/lib/env";

/** Reachable without a session. */
const PUBLIC_PATHS = new Set(["/login", "/offline", "/wallpaper"]);

/**
 * Route prefixes that authenticate themselves: the cron pinger with a bearer
 * secret, and anything outside the browser with a device key. /wallpaper shows
 * only the countdown without a key, and the day's numbers with one.
 */
const PUBLIC_PREFIXES = ["/api/cron", "/api/device", "/api/butler"];

function isPublic(pathname: string): boolean {
  return PUBLIC_PATHS.has(pathname) || PUBLIC_PREFIXES.some((p) => pathname.startsWith(p));
}

/**
 * Refreshes the Supabase session cookie on every request and sends anyone
 * without a session to /login.
 */
export async function updateSession(request: NextRequest) {
  // The demo's one person is always signed in (lib/demo). Never true in a production build.
  if (process.env.NODE_ENV === "development" && DEMO) {
    return request.nextUrl.pathname === "/login" ? NextResponse.redirect(new URL("/now", request.url)) : NextResponse.next({ request });
  }

  let response = NextResponse.next({ request });

  const supabase = createServerClient<Database>(supabaseUrl(), supabaseAnonKey(), {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  // A misconfigured or unreachable Supabase must not 500 the whole app; it
  // degrades to "signed out", and /login explains what is missing.
  //
  // getClaims verifies the token against the project's published signing key
  // in-process, where getUser asked the auth server on every navigation. It
  // still refreshes an expired session first.
  let user = null;
  try {
    const { data } = await supabase.auth.getClaims();
    user = data?.claims?.sub ?? null;
  } catch {
    user = null;
  }

  const { pathname } = request.nextUrl;

  if (!user && !isPublic(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (pathname !== "/") url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  if (user && pathname === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/now";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}
