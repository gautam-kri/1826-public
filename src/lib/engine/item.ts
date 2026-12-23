import type { DeskTask } from "@/lib/engine/desk";
import type { Effect } from "@/lib/engine/goals";

/** A counter a Desk plan task moves. */
export const c = (counter: string, amount = 1): Effect => ({ counter, amount });

export const pad = (n: number) => String(n).padStart(2, "0");

/** A Desk plan task without a set time: about ten XP an hour. */
export function item(
  ref: string,
  goal: DeskTask["goal"],
  minutes: number,
  title: string,
  details: string,
  substeps: string[],
  effects: Effect[] = [],
  extra: Partial<DeskTask> = {},
): DeskTask {
  return { ref, title, startMin: null, slot: "any", minutes, xp: Math.max(3, Math.round(minutes / 6)), details, substeps, goal, effects, ...extra };
}
