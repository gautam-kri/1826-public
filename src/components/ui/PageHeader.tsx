import type { ReactNode } from "react";

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-baseline justify-between gap-3">
      <h1 className="text-[20px] leading-tight text-text nav:text-[24px]">{title}</h1>
      {children}
    </header>
  );
}

/** Placeholder body for a page whose phase has not been built yet. */
export function NotBuiltYet({ what }: { what: string }) {
  return <p className="text-sec text-text-3">{what} arrives in a later phase.</p>;
}
