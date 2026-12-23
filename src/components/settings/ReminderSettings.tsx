"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { saveSettings } from "@/app/settings/actions";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Label } from "@/components/ui/Label";
import { useToast } from "@/components/ui/Toast";
import { formatClock, parseClock } from "@/lib/engine/dates";

export interface ReminderFields {
  quietStartMin: number;
  quietEndMin: number;
  morningReminderMin: number;
}

/** When 1826 may speak up. */
export function ReminderSettings({ initial }: { initial: ReminderFields }) {
  const [quietStart, setQuietStart] = useState(formatClock(initial.quietStartMin));
  const [quietEnd, setQuietEnd] = useState(formatClock(initial.quietEndMin));
  const [morning, setMorning] = useState(formatClock(initial.morningReminderMin));

  const [pending, start] = useTransition();
  const { toast } = useToast();
  const router = useRouter();

  const dirty =
    quietStart !== formatClock(initial.quietStartMin) ||
    quietEnd !== formatClock(initial.quietEndMin) ||
    morning !== formatClock(initial.morningReminderMin);

  function save() {
    const quietStartMin = parseClock(quietStart);
    const quietEndMin = parseClock(quietEnd);
    const morningReminderMin = parseClock(morning);

    if (quietStartMin === null || quietEndMin === null || morningReminderMin === null) {
      toast("One of those times is not a time.", "danger");
      return;
    }

    start(async () => {
      const result = await saveSettings({
        quietStartMin,
        quietEndMin,
        morningReminderMin,
      });

      if (result.error) {
        toast(result.error, "danger");
        return;
      }
      toast("Settings saved.");
      router.refresh();
    });
  }

  return (
    <section className="mb-10">
      <p className="label mb-4">notifications</p>

      <div className="flex flex-col gap-4">
        <Field
          id="morning-time"
          label="morning reminder"
          hint="Today's list and its line to embody, at this time; Butler's morning briefing when he is on."
        >
          <Input
            id="morning-time"
            type="time"
            mono
            value={morning}
            disabled={pending}
            onChange={(e) => setMorning(e.target.value)}
            className="w-[7.5rem] px-2"
          />
        </Field>

        <Field
          id="quiet-start"
          label="quiet hours"
          hint="Nothing is sent inside this window. Otherwise only Butler: his morning briefing, what is left two hours before lights out, a warning on a red day, his night summary, and reminders you ask him for."
        >
          <span className="flex items-center gap-2">
            <Input
              id="quiet-start"
              type="time"
              mono
              aria-label="Quiet hours start"
              value={quietStart}
              disabled={pending}
              onChange={(e) => setQuietStart(e.target.value)}
              className="w-[7.5rem] px-2"
            />
            <span className="text-text-3">to</span>
            <Input
              type="time"
              mono
              aria-label="Quiet hours end"
              value={quietEnd}
              disabled={pending}
              onChange={(e) => setQuietEnd(e.target.value)}
              className="w-[7.5rem] px-2"
            />
          </span>
        </Field>

        {dirty ? (
          <div>
            <Button variant="primary" size="sm" onClick={save} disabled={pending}>
              {pending ? "Saving" : "Save"}
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      <p className="text-sec text-text-3">{hint}</p>
    </div>
  );
}
