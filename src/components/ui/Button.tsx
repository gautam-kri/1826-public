import type { ButtonHTMLAttributes } from "react";

import { cn } from "@/lib/cn";

export type ButtonVariant = "ghost" | "primary" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const base =
  "inline-flex items-center justify-center gap-2 rounded-box border px-3 " +
  "text-left transition-colors duration-150 select-none " +
  "disabled:cursor-not-allowed disabled:opacity-40";

const variants: Record<ButtonVariant, string> = {
  // Ghost is the default: the border is the only chrome.
  ghost: "border-border bg-transparent text-text-2 hover:border-text-3 hover:text-text",
  // Primary is a ghost button with a brighter border. Nothing is filled.
  primary: "border-text-2 bg-transparent text-text hover:bg-surface",
  danger: "border-border bg-transparent text-c-danger hover:border-c-danger",
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-8 text-sec",
  md: "h-10 text-body",
  lg: "h-12 px-4 text-body",
};

export function buttonClass(
  variant: ButtonVariant = "ghost",
  size: ButtonSize = "md",
  className?: string,
) {
  return cn(base, variants[variant], sizes[size], className);
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  variant = "ghost",
  size = "md",
  className,
  type = "button",
  ...props
}: ButtonProps) {
  return <button type={type} className={buttonClass(variant, size, className)} {...props} />;
}
