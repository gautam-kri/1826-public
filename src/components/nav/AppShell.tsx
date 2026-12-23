"use client";

import { usePathname } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { ButlerDock } from "@/components/butler/ButlerDock";

import { BottomTabs } from "@/components/nav/BottomTabs";
import { PendingNavProvider } from "@/components/nav/PendingNav";
import { RouteFade } from "@/components/nav/RouteFade";
import { Sidebar } from "@/components/nav/Sidebar";
import { DEMO_DAY, OWNER } from "@/config/owner";
import { DEMO } from "@/lib/demo/flag";
import { formatDay } from "@/lib/engine/dates";

/** Routes that render without the nav chrome. */
const CHROMELESS = new Set(["/login", "/offline", "/wallpaper"]);

/** On every page of the demo, so it can never be mistaken for somebody's real plan. */
function DemoBanner() {
  if (process.env.NODE_ENV !== "development" || !DEMO) return null;
  return (
    <p role="note" className="mb-6 rounded-box border border-border bg-surface px-3 py-2 text-[13px] text-text-2">
      <span className="label mr-2">demo</span>
      {OWNER.name} is made up, and it is always {formatDay(DEMO_DAY, { day: "numeric", month: "long", year: "numeric" })}. No sign-in, no real database: what you change is gone when the dev server stops.
    </p>
  );
}

/** The nav around every page, and Butler in the corner. */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  // The wallpaper is a screen to look at, not a page: no chrome.
  if (pathname === "/wallpaper") return <>{children}</>;

  if (CHROMELESS.has(pathname)) {
    return <main className="mx-auto w-full max-w-[960px] px-5 py-10">{children}</main>;
  }

  return (
    <PendingNavProvider>
      <Sidebar />
      <div className="nav:pl-[180px]">
        <main className="mx-auto w-full max-w-[960px] px-5 pt-8 pb-24 nav:pb-16">
          <DemoBanner />
          <RouteFade>{children}</RouteFade>
        </main>
      </div>
      <BottomTabs />
      {/* Butler, in the corner of every page. */}
      <Suspense fallback={null}>
        <ButlerDock />
      </Suspense>
    </PendingNavProvider>
  );
}
