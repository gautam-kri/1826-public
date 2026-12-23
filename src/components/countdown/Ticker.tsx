"use client";

import { useStartTicker } from "@/store/tick";

/** Renders nothing; drives the one-second clock for the page it is mounted on. */
export function Ticker() {
  useStartTicker();
  return null;
}
