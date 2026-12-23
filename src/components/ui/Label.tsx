import type { LabelHTMLAttributes } from "react";

import { cn } from "@/lib/cn";

export type LabelProps = LabelHTMLAttributes<HTMLLabelElement>;

/** 11px uppercase, 0.08em tracking, --text-3. */
export function Label({ className, ...props }: LabelProps) {
  return <label className={cn("label block", className)} {...props} />;
}
