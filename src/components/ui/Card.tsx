import type { HTMLAttributes } from "react";

import { cn } from "@/lib/cn";

export type CardProps = HTMLAttributes<HTMLDivElement>;

/** Surface + 1px border. No title chrome, no shadow. */
export function Card({ className, ...props }: CardProps) {
  return <div className={cn("rounded-box border border-border bg-surface p-4", className)} {...props} />;
}
