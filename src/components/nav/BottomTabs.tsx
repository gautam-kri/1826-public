"use client";

import { usePathname } from "next/navigation";

import { NAV_ITEMS, isActive } from "@/components/nav/items";
import { NavLink } from "@/components/nav/NavLink";
import { usePendingNav } from "@/components/nav/PendingNav";
import { cn } from "@/lib/cn";

export function BottomTabs() {
  const pathname = usePathname();
  const { pendingHref } = usePendingNav();
  const current = pendingHref ?? pathname;

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-6 border-t border-border bg-bg pb-[env(safe-area-inset-bottom)] nav:hidden"
    >
      {NAV_ITEMS.map((item) => {
        const active = isActive(current, item.href);
        return (
          <NavLink
            key={item.href}
            href={item.href}
            active={active}
            // The comet rides a rectangle inset from the cell, clear of the bar's top border.
            cometClassName="inset-x-0.5 inset-y-2.5"
            className={cn(
              "flex h-14 items-center justify-center px-1 text-[11px] transition-colors duration-150",
              active ? "text-text" : "text-text-3",
            )}
          >
            {item.label}
          </NavLink>
        );
      })}
    </nav>
  );
}
