"use client";

import { useLayoutEffect, useRef, type Ref, type TextareaHTMLAttributes } from "react";

import { fieldClass } from "@/components/ui/Input";
import { cn } from "@/lib/cn";

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** Grow downward with the text instead of scrolling inside the box. On by default. */
  autoGrow?: boolean;
  ref?: Ref<HTMLTextAreaElement>;
}

/**
 * A text box that grows as it is typed into, so everything written stays in
 * view. `rows` is its smallest height: `rows={1}` for a box that starts as one
 * line, like the meal and money notes.
 */
export function Textarea({ className, rows = 5, autoGrow = true, value, ref, ...props }: TextareaProps) {
  const inner = useRef<HTMLTextAreaElement | null>(null);

  useLayoutEffect(() => {
    const el = inner.current;
    if (!el || !autoGrow) return;

    const fit = () => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight + (el.offsetHeight - el.clientHeight)}px`;
    };
    fit();

    // A narrower screen wraps the same text onto more lines.
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [value, autoGrow]);

  return (
    <textarea
      ref={(node) => {
        inner.current = node;
        if (typeof ref === "function") ref(node);
        else if (ref) ref.current = node;
      }}
      rows={rows}
      value={value}
      className={cn(fieldClass, autoGrow ? "resize-none overflow-hidden" : "resize-y", "leading-relaxed", className)}
      {...props}
    />
  );
}
