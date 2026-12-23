"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";

import { usePendingNav } from "@/components/nav/PendingNav";
import { cn } from "@/lib/cn";

/**
 * A nav tab. Pressing it sends a small comet once round its rectangle, and
 * clicking it switches the shell to that tab's skeleton straight away.
 */
export function NavLink({
  href,
  active,
  className,
  cometClassName,
  children,
}: {
  href: string;
  active: boolean;
  className?: string;
  /** Where the comet's rectangle sits inside the link; the whole link by default. */
  cometClassName?: string;
  children: ReactNode;
}) {
  const { begin } = usePendingNav();
  const [comet, setComet] = useState(0);

  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={cn("relative", className)}
      onPointerDown={(e) => {
        if (e.button === 0) setComet((n) => n + 1);
      }}
      onClick={(e) => {
        // A new tab or window is not this shell's navigation.
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        // Keyboard activation has no pointerdown.
        if (e.detail === 0) setComet((n) => n + 1);
        begin(href);
      }}
    >
      {children}
      {comet > 0 ? (
        <span
          key={comet}
          aria-hidden="true"
          className={cn("comet", cometClassName)}
          onAnimationEnd={(e) => {
            if (e.animationName === "comet-fade") setComet(0);
          }}
        />
      ) : null}
    </Link>
  );
}
