"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { stopCampaign } from "@/app/settings/life-actions";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/Confirm";
import { useToast } from "@/components/ui/Toast";

export interface CampaignRow {
  id: string;
  title: string;
  goalId: string;
  goal: string;
  start: string;
  end: string | null;
  done: number;
  of: number;
  minutes: number;
  status: "active" | "done" | "stopped";
}

const short = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;

/** The goals on the timeline, with a way to take one off. */
export function CampaignList({ rows }: { rows: CampaignRow[] }) {
  const [pending, start] = useTransition();
  const confirm = useConfirm();
  const { toast } = useToast();
  const router = useRouter();

  async function stop(row: CampaignRow) {
    const ok = await confirm({
      title: `Take ${row.title} off the timeline?`,
      detail: `${row.of - row.done} sessions not done are dropped. What you did still counts.`,
      confirmLabel: "Take it off",
    });
    if (!ok) return;
    start(async () => {
      const result = await stopCampaign(row.id);
      if (result.error) toast(result.error, "danger");
      else router.refresh();
    });
  }

  const active = rows.filter((r) => r.status === "active");
  const past = rows.filter((r) => r.status !== "active").slice(0, 10);

  return (
    <div className="flex flex-col gap-4">
      {active.length === 0 ? (
        <p className="text-sec text-text-3">
          Nothing on the timeline. Open any goal on the <Link href="/goals" className="underline underline-offset-4 hover:text-text-2">Goals</Link> tab and put it on.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {active.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 rounded-box border border-border bg-surface px-4 py-3">
              <div className="min-w-0 flex-1">
                <Link href={`/goals/${r.goalId}`} className="text-body text-text hover:underline">
                  {r.title}
                </Link>
                <p className="num mt-0.5 text-[12px] text-text-3">
                  {r.done} of {r.of} sessions · {r.minutes} min a day · {short(r.start)}
                  {r.end ? ` to ${short(r.end)}` : " until done"}
                </p>
              </div>
              <Button size="sm" variant="danger" onClick={() => void stop(r)} disabled={pending}>
                Take off
              </Button>
            </li>
          ))}
        </ul>
      )}
      {past.length > 0 ? (
        <div>
          <p className="label mb-2">finished or taken off</p>
          <ul className="flex flex-col gap-1">
            {past.map((r) => (
              <li key={r.id} className="text-sec text-text-3">
                {r.title}
                <span className="num">
                  {" "}
                  · {r.done} of {r.of} · {r.status === "done" ? "finished" : "taken off"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
