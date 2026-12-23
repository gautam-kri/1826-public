"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { buttonClass } from "@/components/ui/Button";
import { Select } from "@/components/ui/Select";
import { formatMonthLabel } from "@/lib/engine/dates";

/** ‹ month › for a page that shows one month at a time. */
export function MonthNav({
  month,
  months,
  basePath,
  param = "m",
}: {
  month: string;
  /** Month starts, newest first. */
  months: string[];
  basePath: string;
  param?: string;
}) {
  const router = useRouter();
  const index = months.indexOf(month);
  const older = index >= 0 && index < months.length - 1 ? months[index + 1] : null;
  const newer = index > 0 ? months[index - 1] : null;
  const href = (m: string) => `${basePath}?${param}=${m}`;

  return (
    <div className="flex items-center gap-2">
      <Arrow href={older ? href(older) : null} label="Previous month">
        ‹
      </Arrow>
      <Select
        aria-label="Month"
        value={month}
        onChange={(e) => router.push(href(e.target.value))}
        className="w-auto"
      >
        {months.map((m) => (
          <option key={m} value={m}>
            {formatMonthLabel(m)}
          </option>
        ))}
      </Select>
      <Arrow href={newer ? href(newer) : null} label="Next month">
        ›
      </Arrow>
    </div>
  );
}

function Arrow({ href, label, children }: { href: string | null; label: string; children: ReactNode }) {
  if (!href) {
    return (
      <span aria-hidden="true" className={buttonClass("ghost", "md", "pointer-events-none px-3 opacity-30")}>
        {children}
      </span>
    );
  }
  return (
    <Link href={href} aria-label={label} className={buttonClass("ghost", "md", "px-3")}>
      {children}
    </Link>
  );
}
