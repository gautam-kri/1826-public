import "server-only";

import { callJson } from "@/lib/ai/gemini";
import { judgeSchema, judgeSystem } from "@/lib/ai/prompts/life";
import { goalCatalogue } from "@/lib/db/catalogue";
import type { LifeState } from "@/lib/db/life";
import { goalPath } from "@/lib/db/todayView";
import { localDay } from "@/lib/engine/dates";
import { contribution, type Effect } from "@/lib/engine/goals";

export interface Judged {
  title: string;
  goalId: string | null;
  goalPath: string | null;
  minutes: number;
  effects: Effect[];
  substeps: string[];
  details: string | null;
  note: string | null;
  /** What it does to its goal's bar, and to the top-level goal's, in percent. */
  goalPct: number;
  rootPct: number;
}

/**
 * A few typed words turned into a checklist item: which goal it serves
 * and how much. The model judges which goal and how many units; the engine
 * works out what that does to the bar. Nothing is saved here. Throws AiError
 * when the model cannot be reached.
 */
export async function judgeText(
  life: LifeState,
  input: { text: string; mode: "add" | "log"; goalId?: string | null; minutes?: number | null },
): Promise<Judged> {
  const { text, mode, goalId, minutes } = input;
  const hint = [
    goalId && life.tree.byId.has(goalId) ? `He says it is for goal ${goalId}.` : "",
    minutes ? `He says it takes ${minutes} minutes.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const judged = await callJson(judgeSchema, judgeSystem(mode, localDay(), goalCatalogue(life)), `${text}${hint ? `\n\n${hint}` : ""}`);

  const chosen = goalId && life.tree.byId.has(goalId) ? goalId : judged.goal_id && life.tree.byId.has(judged.goal_id) ? judged.goal_id : null;
  const taskMinutes = minutes ?? judged.minutes;
  const effects: Effect[] = [];
  if (chosen) {
    effects.push({
      goalId: chosen,
      minutes: taskMinutes,
      ...(judged.units !== null ? { units: judged.units } : {}),
      ...(judged.value !== null ? { value: judged.value } : {}),
    });
  }
  for (const c of judged.counters) {
    effects.push({ counter: c.counter, amount: c.amount });
    if (c.counter === "interviews") effects.push({ counter: "conversations", amount: c.amount });
  }

  const c = chosen ? contribution(life.tree, life.inputs, life.progress, chosen, effects, life.keyToId, false) : null;
  return {
    title: judged.title,
    goalId: chosen,
    goalPath: chosen ? goalPath(life, chosen) : null,
    minutes: taskMinutes,
    effects,
    substeps: judged.substeps,
    details: judged.details || null,
    note: judged.note || null,
    goalPct: c ? c.goal * 100 : 0,
    rootPct: c ? c.root * 100 : 0,
  };
}
