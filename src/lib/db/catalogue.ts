import "server-only";

import type { LifeState } from "@/lib/db/life";
import { goalPath } from "@/lib/db/todayView";

/**
 * The goals, written out for the model: one line each, with how the goal is
 * measured and where it stands, so it can pick the right one and the right
 * units. Watch-list titles show their episodes left.
 */
export function goalCatalogue(life: LifeState, opts: { includeDone?: boolean } = {}): string {
  return life.rows
    .filter((r) => opts.includeDone || r.status !== "done")
    .map((r) => {
      const node = life.tree.byId.get(r.id);
      const totals = life.inputs.totals.get(r.id);
      let measure = r.model as string;
      if (r.model === "count") {
        const done = (node?.currentValue ?? 0) + (totals?.units ?? 0);
        measure = `count: ${done} of ${r.target_value ?? "?"} ${r.unit ?? ""}`.trim();
      } else if (r.model === "metric") {
        measure = `reading in ${r.unit ?? "units"}: now ${totals?.value ?? r.current_value ?? "unknown"}, target ${r.target_value ?? "?"}`;
      } else if (r.model === "effort") {
        measure = `effort: ${Math.round((totals?.minutes ?? 0) / 60)} h so far`;
      }
      const reserve = r.status === "reserve" ? " (in reserve)" : "";
      return `${r.id} | ${goalPath(life, r.id)}${reserve} | ${measure}`;
    })
    .join("\n");
}
