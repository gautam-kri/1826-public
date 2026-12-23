"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { Button } from "@/components/ui/Button";

export interface ConfirmOptions {
  /** A question, e.g. "Delete this expense?" */
  title: string;
  /** What is about to go, so the owner can tell they tapped the right one. */
  detail?: string;
  /** Defaults to "Delete". */
  confirmLabel?: string;
}

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Confirm | null>(null);

interface Pending extends ConfirmOptions {
  resolve: (ok: boolean) => void;
}

/**
 * One "are you sure" dialog for the whole app. Anything destructive asks
 * through `useConfirm()` and waits for the answer, so a stray tap never
 * removes a log. Cancel is focused first; Escape and a tap outside cancel.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<Pending | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const confirm = useCallback<Confirm>(
    (options) => new Promise<boolean>((resolve) => setPending({ ...options, resolve })),
    [],
  );

  const answer = useCallback(
    (ok: boolean) => {
      pending?.resolve(ok);
      setPending(null);
    },
    [pending],
  );

  useEffect(() => {
    if (!pending) return;

    dialogRef.current?.querySelector<HTMLButtonElement>("[data-cancel]")?.focus();

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") answer(false);
    }
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [pending, answer]);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {pending ? (
        <div className="fixed inset-0 z-[70] flex items-end justify-center p-4 sm:items-center">
          <div className="absolute inset-0 bg-bg/85" onClick={() => answer(false)} aria-hidden="true" />
          <div
            ref={dialogRef}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
            aria-describedby={pending.detail ? "confirm-detail" : undefined}
            className="relative w-full max-w-sm rounded-box border border-border bg-surface p-5"
          >
            <h2 id="confirm-title" className="text-body text-text">
              {pending.title}
            </h2>
            {pending.detail ? (
              <p id="confirm-detail" className="mt-2 whitespace-pre-line break-words text-sec text-text-2">
                {pending.detail}
              </p>
            ) : null}
            <div className="mt-5 grid grid-cols-2 gap-3">
              <Button data-cancel onClick={() => answer(false)}>
                Cancel
              </Button>
              <Button variant="danger" onClick={() => answer(true)}>
                {pending.confirmLabel ?? "Delete"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </ConfirmContext.Provider>
  );
}

export function useConfirm(): Confirm {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm must be used inside <ConfirmProvider>");
  return ctx;
}
