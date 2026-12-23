"use client";

import { useEffect } from "react";
import { create } from "zustand";

import { nowMs as clockMs } from "@/lib/clock";

/**
 * The one-second heartbeat behind the countdown, the elapsed percentage and the
 * draining today-bar. A single interval feeds every subscriber, so /now stays
 * cheap no matter how many surfaces tick.
 */
interface TickState {
  /** Epoch milliseconds, or 0 before the ticker has started. */
  now: number;
  setNow: (now: number) => void;
}

export const useTickStore = create<TickState>((set) => ({
  now: 0,
  setNow: (now) => set({ now }),
}));

/**
 * Current time, falling back to the value the server rendered with until the
 * ticker starts. That fallback is what keeps hydration from mismatching.
 */
export function useNow(serverNowMs: number): number {
  const now = useTickStore((s) => s.now);
  return now === 0 ? serverNowMs : now;
}

/** Starts the heartbeat. Mount exactly once per page that needs it. */
export function useStartTicker() {
  useEffect(() => {
    const setNow = useTickStore.getState().setNow;
    setNow(clockMs());
    const id = window.setInterval(() => setNow(clockMs()), 1000);
    return () => window.clearInterval(id);
  }, []);
}
