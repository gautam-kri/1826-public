import type { NextRequest } from "next/server";

import { updateSession } from "@/lib/db/middleware";

export async function middleware(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Everything except Next's own assets and the files that must be fetched
     * while signed out: the manifest, the service worker, icons, and the
     * Digital Asset Links file that lets the Android app open 1826 full screen.
     */
    "/((?!_next/static|_next/image|favicon.ico|manifest.webmanifest|sw.js|swe-worker-.*|icons/.*|\\.well-known/.*|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|webmanifest)$).*)",
  ],
};
