"use client";

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { NAV_ITEMS } from "@/components/nav/items";

/**
 * A tapped tab switches at once. The server still has to build the page, so
 * until the route actually changes the shell shows that tab's skeleton in
 * place of the old page (and the nav marks the new tab). Whatever the route
 * becomes next, the wait is over.
 */

interface PendingNav {
  /** The tab being opened, until the route changes. */
  pendingHref: string | null;
  /** True for the first render after a route arrived through its skeleton. */
  arrivedViaSkeleton: boolean;
  begin: (href: string) => void;
}

const PendingNavContext = createContext<PendingNav>({
  pendingHref: null,
  arrivedViaSkeleton: false,
  begin: () => {},
});

/** Gives up on a navigation that never lands (offline, say) and shows the old page again. */
const GIVE_UP_MS = 12_000;

export function PendingNavProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [arrivedViaSkeleton, setArrivedViaSkeleton] = useState(false);
  const [seenPathname, setSeenPathname] = useState(pathname);

  // The route changed: whatever was pending has landed.
  if (pathname !== seenPathname) {
    setSeenPathname(pathname);
    setArrivedViaSkeleton(pendingHref !== null);
    setPendingHref(null);
  }

  useEffect(() => {
    if (pendingHref === null) return;
    const id = window.setTimeout(() => setPendingHref(null), GIVE_UP_MS);
    return () => window.clearTimeout(id);
  }, [pendingHref]);

  function begin(href: string) {
    if (href === pathname) return;
    window.scrollTo(0, 0);
    setPendingHref(href);
  }

  return (
    <PendingNavContext.Provider value={{ pendingHref, arrivedViaSkeleton, begin }}>
      {children}
    </PendingNavContext.Provider>
  );
}

export function usePendingNav(): PendingNav {
  return useContext(PendingNavContext);
}

/** The skeleton's title for a tab: its nav label, none for /now (which has no title). */
export function skeletonTitle(href: string): string | undefined {
  if (href === "/now") return undefined;
  return NAV_ITEMS.find((item) => item.href === href)?.label;
}
