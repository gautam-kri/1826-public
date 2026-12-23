import type { NextConfig } from "next";
import withSerwistInit from "@serwist/next";

import { DEMO, demoConflict } from "./src/lib/demo/flag";

// The demo and a real database never run side by side: say so before starting.
const conflict = DEMO ? demoConflict(process.env) : null;
if (conflict) throw new Error(conflict);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // The demo's in-process Postgres (src/lib/demo) ships a WASM file it loads itself.
  serverExternalPackages: ["@electric-sql/pglite"],
  experimental: {
    // Going back to a tab seen in the last 30 seconds reuses it instead of
    // asking the server again. Saving anything refreshes it regardless.
    staleTimes: { dynamic: 30 },
  },
};

// Changes once per build, so the precached offline shell is refreshed with it.
const buildRevision = Date.now().toString(36);

const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  cacheOnNavigation: true,
  reloadOnOnline: true,
  // The offline shell is the document fallback, so it has to be precached.
  additionalPrecacheEntries: [{ url: "/offline", revision: buildRevision }],
  // The service worker is not useful in dev and makes hot reload confusing.
  disable: process.env.NODE_ENV === "development",
});

export default withSerwist(nextConfig);
