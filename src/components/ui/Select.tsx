import type { SelectHTMLAttributes } from "react";

import { fieldClass } from "@/components/ui/Input";
import { cn } from "@/lib/cn";

export type SelectProps = SelectHTMLAttributes<HTMLSelectElement>;

export function Select({ className, children, ...props }: SelectProps) {
  return (
    <select className={cn(fieldClass, "appearance-none pr-8", className)} {...props}>
      {children}
    </select>
  );
}
