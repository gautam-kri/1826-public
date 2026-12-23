"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { saveDayShape } from "@/app/settings/life-actions";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { useToast } from "@/components/ui/Toast";
import { formatClock, parseClock } from "@/lib/engine/dates";

export interface DayShapeFields {
  wakeMin: number;
  sleepMin: number;
  kcalTarget: number;
  soundOn: boolean;
  useCanteenMenu: boolean;
  hasMenu: boolean;
}

/** When the day starts and ends, the calorie line, the sounds. */
export function DayShape({ initial }: { initial: DayShapeFields }) {
  const [wake, setWake] = useState(formatClock(initial.wakeMin));
  const [sleep, setSleep] = useState(formatClock(initial.sleepMin));
  const [kcal, setKcal] = useState(String(initial.kcalTarget));
  const [sound, setSound] = useState(initial.soundOn);
  const [menu, setMenu] = useState(initial.useCanteenMenu);
  const [pending, start] = useTransition();
  const { toast } = useToast();
  const router = useRouter();

  const dirty =
    wake !== formatClock(initial.wakeMin) ||
    sleep !== formatClock(initial.sleepMin) ||
    kcal !== String(initial.kcalTarget) ||
    sound !== initial.soundOn ||
    menu !== initial.useCanteenMenu;

  function save() {
    const wakeMin = parseClock(wake);
    const sleepMin = parseClock(sleep);
    const kcalTarget = Number(kcal);
    if (wakeMin === null || sleepMin === null) {
      toast("One of those times is not a time.", "danger");
      return;
    }
    if (!Number.isInteger(kcalTarget)) {
      toast("The calorie line is a whole number.", "danger");
      return;
    }
    start(async () => {
      const result = await saveDayShape({ wakeMin, sleepMin, kcalTarget, soundOn: sound, useCanteenMenu: menu });
      if (result.error) toast(result.error, "danger");
      else {
        toast("Saved. Today's list is laid out again.");
        router.refresh();
      }
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="wake">Wake up</Label>
          <Input id="wake" type="time" value={wake} onChange={(e) => setWake(e.target.value)} className="num" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="sleep">Lights out</Label>
          <Input id="sleep" type="time" value={sleep} onChange={(e) => setSleep(e.target.value)} className="num" />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="kcal">Calorie line</Label>
          <Input id="kcal" inputMode="numeric" value={kcal} onChange={(e) => setKcal(e.target.value.replace(/[^\d]/g, ""))} className="num" />
        </div>
      </div>
      <p className="-mt-2 text-[13px] text-text-3">
        The Desk plan&rsquo;s days keep their own times. Going over the calorie line trims the next three days a little, never below 1,500.
      </p>
      <label className="flex items-center gap-3 text-sec text-text-2">
        <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} className="h-4 w-4 accent-[var(--c-ok)]" />
        Sounds when you tick things off
      </label>
      <label className="flex items-center gap-3 text-sec text-text-2">
        <input type="checkbox" checked={menu} disabled={!initial.hasMenu} onChange={(e) => setMenu(e.target.checked)} className="h-4 w-4 accent-[var(--c-ok)]" />
        Pick dishes from the canteen menu each day{initial.hasMenu ? "" : " (upload the menu first)"}
      </label>
      <div>
        <Button variant="primary" onClick={save} disabled={!dirty || pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
    </div>
  );
}
