"use client";

import { Button } from "@/components/ui/Button";

/**
 * Saving through a flaky connection. A save that gets no answer at all — the
 * network dropped, the server was slow to wake, or the app was updated under an
 * open page — is sent again. Only saves that are safe to repeat go through
 * here (a memory, a class), so one that landed and only lost its answer does
 * no harm the second time.
 */

const ATTEMPTS = 3;
const PAUSE_MS = 1200;

export const UNSAVED_ERROR = "Could not reach the server, so nothing was saved. What you wrote is still here.";
export const UNREACHABLE = "Could not reach the server. What you wrote is still here: try again.";

/** Runs a server action, again after a pause if it throws, and at last returns `UNSAVED_ERROR` instead of throwing. */
export async function retrySave<T extends { error?: string }>(run: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (cause) {
      if (attempt >= ATTEMPTS) {
        console.error("Save failed", cause);
        const failed: { error?: string } = { error: UNSAVED_ERROR };
        return failed as T;
      }
      await new Promise((resolve) => window.setTimeout(resolve, PAUSE_MS * attempt));
    }
  }
}

/** A route's JSON answer, or an error saying what came back instead (a timeout, the host's error page). */
export async function readJson<T extends object>(response: Response): Promise<Partial<T> & { error?: string }> {
  try {
    return (await response.json()) as Partial<T> & { error?: string };
  } catch {
    const failed: { error?: string } = {
      error:
        response.status >= 500
          ? `The server did not answer (${response.status}). What you wrote is still here: try again.`
          : `The server sent something unexpected (${response.status}). Try again.`,
    };
    return failed as Partial<T> & { error?: string };
  }
}

/** Under proposals that could not be saved: they are still here, and a reload clears most of what stops a save. */
export function SaveFailed({ className = "" }: { className?: string }) {
  return (
    <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 ${className}`}>
      <p className="text-sec text-c-danger">
        {UNSAVED_ERROR} Save again, or reload the app and save it from there.
      </p>
      <Button size="sm" onClick={() => window.location.reload()}>
        Reload
      </Button>
    </div>
  );
}
