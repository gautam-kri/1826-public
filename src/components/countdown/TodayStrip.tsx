import Link from "next/link";

import { GAME_START_LABEL } from "@/lib/constants";
import { cn } from "@/lib/cn";
import { BLUE_AT, tickedShare } from "@/lib/engine/game";
import { skillColour } from "@/lib/life/skills";

/**
 * Today's list as one thin strip under the draining bar: a piece per
 * task, as wide as its time, lit in its goal's colour once ticked. The gap
 * between time gone and work done, at a glance.
 */
export function TodayStrip({
  tasks,
  completion,
  xp,
  onLeave,
  sick = false,
  preseason = false,
}: {
  tasks: Array<{ minutes: number; done: boolean; skill: string | null; source: string }>;
  completion: number;
  xp: number;
  onLeave: string | null;
  /** The leave is sick (a cold, a bad back, recovery). */
  sick?: boolean;
  /** The warm-up: its one list, counted, no XP. */
  preseason?: boolean;
}) {
  const total = tasks.reduce((s, t) => s + Math.max(t.minutes, 5), 0);
  const done = tasks.filter((t) => t.done).length;
  const share = tickedShare(tasks);
  return (
    <Link href="/today" className="group mt-3 block">
      <div className="flex h-2.5 gap-px overflow-hidden rounded-box bg-surface-2" aria-hidden="true">
        {tasks.map((t, i) => (
          <span
            key={i}
            className={cn("h-full", t.done ? "" : "bg-border")}
            style={{
              width: `${(Math.max(t.minutes, 5) / Math.max(1, total)) * 100}%`,
              background: t.done ? skillColour(t.skill) : undefined,
            }}
          />
        ))}
      </div>
      <p className="mt-2 flex flex-wrap justify-between gap-2 text-sec text-text-3 group-hover:text-text-2">
        {onLeave ? (
          <span className={sick ? "text-day-sick" : "text-day-pink"}>
            {sick ? "Sick" : "On leave"}: {onLeave}
          </span>
        ) : preseason ? (
          <span>
            Before {GAME_START_LABEL}: <span className={cn("num", tasks.length > 0 && done === tasks.length ? "text-day-green" : "text-day-blue")}>{done}</span> of{" "}
            <span className="num">{tasks.length}</span> done, no routine until then
          </span>
        ) : (
          <span>
            {/* The percent is by time; its colour by how many tasks are ticked. */}
            <span className={cn("num", tasks.length > 0 && done === tasks.length ? "text-day-green" : share >= BLUE_AT && tasks.length > 0 ? "text-day-blue" : "text-day-red")}>
              {Math.round(completion * 100)}%
            </span>{" "}
            of
            today&apos;s work · <span className="num">{done}</span> of <span className="num">{tasks.length}</span> ticked
          </span>
        )}
        {preseason ? <span className="text-text-3">XP from {GAME_START_LABEL}</span> : <span className="num text-xp">+{xp} XP</span>}
      </p>
    </Link>
  );
}
