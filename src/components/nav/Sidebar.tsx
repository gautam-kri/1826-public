"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { NAV_ITEMS, isActive } from "@/components/nav/items";
import { NavLink } from "@/components/nav/NavLink";
import { usePendingNav } from "@/components/nav/PendingNav";
import { cn } from "@/lib/cn";

export function Sidebar() {
  const pathname = usePathname();
  const { pendingHref } = usePendingNav();
  const current = pendingHref ?? pathname;

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-y-0 left-0 hidden w-[180px] flex-col border-r border-border px-5 py-6 nav:flex"
    >
      <Link href="/now" className="num mb-8 text-[20px] tracking-[0.12em] text-text">
        1826
      </Link>

      <ul className="flex flex-col gap-1">
        {NAV_ITEMS.map((item) => {
          const active = isActive(current, item.href);
          return (
            <li key={item.href}>
              {/* -mx-2 px-2 gives the comet room without moving the label. */}
              <NavLink
                href={item.href}
                active={active}
                className={cn(
                  "-mx-2 block rounded-box px-2 py-2 text-body transition-colors duration-150",
                  active ? "text-text" : "text-text-3 hover:text-text-2",
                )}
              >
                {item.label}
              </NavLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
