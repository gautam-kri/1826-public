"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { skeletonTitle, usePendingNav } from "@/components/nav/PendingNav";
import { PageSkeleton } from "@/components/ui/PageSkeleton";

/**
 * The only route transition: a 300ms opacity fade. While a tapped tab is still
 * loading, its skeleton stands in for the old page, which stays mounted but
 * hidden in case the navigation never lands. A page that arrives through its
 * skeleton does not fade in a second time.
 */
export function RouteFade({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { pendingHref, arrivedViaSkeleton } = usePendingNav();

  return (
    <>
      <div
        key={pathname}
        hidden={pendingHref !== null}
        className={arrivedViaSkeleton ? undefined : "animate-fade-in"}
      >
        {children}
      </div>
      {pendingHref !== null ? (
        <div key={pendingHref} className="animate-fade-in">
          <PageSkeleton title={skeletonTitle(pendingHref)} />
        </div>
      ) : null}
    </>
  );
}
