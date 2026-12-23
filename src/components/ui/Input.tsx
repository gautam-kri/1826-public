import type { InputHTMLAttributes, Ref } from "react";

import { cn } from "@/lib/cn";

export const fieldClass =
  "w-full rounded-box border border-border bg-surface px-3 py-2 text-body text-text " +
  "placeholder:text-text-3 transition-colors duration-150 " +
  "hover:border-text-3 focus:border-text-2 focus:outline-none " +
  "disabled:cursor-not-allowed disabled:opacity-40";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** Render the value in the mono face — use for anything numeric. */
  mono?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function Input({ className, mono, ...props }: InputProps) {
  return <input className={cn(fieldClass, mono && "num", className)} {...props} />;
}
