"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { addRoutine, deleteRoutine, saveRoutine, type RoutineFields } from "@/app/settings/life-actions";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/Confirm";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/cn";
import { formatClock, parseClock } from "@/lib/engine/dates";

type Slot = RoutineFields["slot"];
type Kind = RoutineFields["kind"];

interface Variant {
  title?: string;
  details?: string;
  substeps?: string[];
  minutes?: number;
}

export interface EditableRoutine {
  id: string;
  key: string | null;
  title: string;
  details: string | null;
  substeps: string[];
  weekdays: number[];
  variants: Record<string, Variant>;
  slot: Slot;
  atMin: number | null;
  minutes: number;
  kind: Kind;
  target: { label: string; unit?: string; max?: number; min?: number } | null;
  xp: number | null;
  goalId: string | null;
  onLeave: boolean;
  active: boolean;
}

const DAY_SHORT = ["M", "T", "W", "T", "F", "S", "S"];
const DAY_NAME = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const SLOTS: Slot[] = ["wake", "morning", "midday", "afternoon", "evening", "night", "any"];

const lines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);

function daysText(days: number[]): string {
  if (days.length === 7) return "every day";
  if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d))) return "weekdays";
  return days.map((d) => DAY_NAME[d - 1]).join(", ");
}

type VariantDraft = { title: string; minutes: string; steps: string; details: string };

interface Draft {
  title: string;
  details: string;
  steps: string;
  weekdays: number[];
  at: string;
  slot: Slot;
  minutes: string;
  kind: Kind;
  targetLabel: string;
  targetUnit: string;
  targetMax: string;
  targetMin: string;
  xp: string;
  goalId: string;
  onLeave: boolean;
  active: boolean;
  variants: Record<string, VariantDraft>;
}

function draftOf(r: EditableRoutine | null): Draft {
  const variants: Record<string, VariantDraft> = {};
  for (const [d, v] of Object.entries(r?.variants ?? {})) {
    variants[d] = { title: v.title ?? "", minutes: v.minutes === undefined ? "" : String(v.minutes), steps: (v.substeps ?? []).join("\n"), details: v.details ?? "" };
  }
  return {
    title: r?.title ?? "",
    details: r?.details ?? "",
    steps: (r?.substeps ?? []).join("\n"),
    weekdays: r?.weekdays ?? [1, 2, 3, 4, 5, 6, 7],
    at: r?.atMin === null || r?.atMin === undefined ? "" : formatClock(r.atMin),
    slot: r?.slot ?? "any",
    minutes: String(r?.minutes ?? 15),
    kind: r?.kind ?? "task",
    targetLabel: r?.target?.label ?? "",
    targetUnit: r?.target?.unit ?? "",
    targetMax: r?.target?.max === undefined ? "" : String(r.target.max),
    targetMin: r?.target?.min === undefined ? "" : String(r.target.min),
    xp: r?.xp === null || r?.xp === undefined ? "" : String(r.xp),
    goalId: r?.goalId ?? "",
    onLeave: r?.onLeave ?? false,
    active: r?.active ?? true,
    variants,
  };
}

function fieldsOf(d: Draft): RoutineFields | string {
  const atMin = d.at.trim() ? parseClock(d.at) : null;
  if (d.at.trim() && atMin === null) return "That time is not a time.";
  const minutes = Number(d.minutes);
  if (!Number.isInteger(minutes) || minutes < 0 || minutes > 600) return "Minutes is a whole number up to 600.";
  const variants: RoutineFields["variants"] = {};
  for (const [day, v] of Object.entries(d.variants)) {
    const vm = v.minutes.trim() ? Number(v.minutes) : undefined;
    variants[day] = {
      ...(v.title.trim() ? { title: v.title.trim() } : {}),
      ...(v.details.trim() ? { details: v.details.trim() } : {}),
      ...(lines(v.steps).length > 0 ? { substeps: lines(v.steps) } : {}),
      ...(vm !== undefined && Number.isInteger(vm) ? { minutes: vm } : {}),
    };
  }
  const num = (s: string) => (s.trim() && !Number.isNaN(Number(s)) ? Number(s) : undefined);
  return {
    title: d.title,
    details: d.details || null,
    substeps: lines(d.steps),
    weekdays: d.weekdays,
    atMin: atMin === null || atMin >= 1440 ? null : atMin,
    slot: d.slot,
    minutes,
    kind: d.kind,
    target:
      d.kind === "task"
        ? null
        : { label: d.targetLabel || d.title, ...(d.targetUnit ? { unit: d.targetUnit } : {}), ...(num(d.targetMax) !== undefined ? { max: num(d.targetMax) } : {}), ...(num(d.targetMin) !== undefined ? { min: num(d.targetMin) } : {}) },
    xp: d.xp.trim() ? Number(d.xp) : null,
    goalId: d.goalId || null,
    onLeave: d.onLeave,
    active: d.active,
    variants,
  };
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn("flex flex-col gap-1.5", className)}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

const selectClass = "h-10 rounded-box border border-border bg-surface px-2 text-body text-text";

function RoutineForm({
  initial,
  goals,
  busy,
  onSave,
  onCancel,
}: {
  initial: EditableRoutine | null;
  goals: Array<{ id: string; path: string }>;
  busy: boolean;
  onSave: (f: RoutineFields) => void;
  onCancel: () => void;
}) {
  const [d, setD] = useState<Draft>(draftOf(initial));
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((prev) => ({ ...prev, [k]: v }));
  const setVariant = (day: number, patch: Partial<VariantDraft>) =>
    setD((prev) => ({
      ...prev,
      variants: { ...prev.variants, [day]: { ...(prev.variants[day] ?? { title: "", minutes: "", steps: "", details: "" }), ...patch } },
    }));
  const isKcal = d.targetUnit.trim().toLowerCase() === "kcal";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const f = fieldsOf(d);
        if (typeof f === "string") setError(f);
        else {
          setError(null);
          onSave(f);
        }
      }}
      className="mt-3 flex flex-col gap-4 rounded-box border border-border bg-bg p-4"
    >
      <Field label="Title">
        <Input value={d.title} onChange={(e) => set("title", e.target.value)} maxLength={160} autoFocus />
      </Field>
      {isKcal ? <p className="-mt-2 text-[12px] text-text-3">{"{kcal}"} in the title becomes the day&apos;s calorie line.</p> : null}
      <Field label="What it is (shown when expanded)">
        <Textarea rows={2} value={d.details} onChange={(e) => set("details", e.target.value)} maxLength={8000} />
      </Field>
      <Field label="Steps, one per line">
        <Textarea rows={3} value={d.steps} onChange={(e) => set("steps", e.target.value)} />
      </Field>

      <div className="flex flex-col gap-1.5">
        <span className="label">Days</span>
        <div className="flex gap-1">
          {DAY_SHORT.map((w, i) => {
            const day = i + 1;
            const on = d.weekdays.includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={on}
                aria-label={DAY_NAME[i]}
                onClick={() => set("weekdays", on ? d.weekdays.filter((x) => x !== day) : [...d.weekdays, day].sort((a, b) => a - b))}
                className={cn("num h-9 w-9 rounded-box border text-sec", on ? "border-text-2 bg-surface-2 text-text" : "border-border text-text-3")}
              >
                {w}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="At a set time">
          <Input type="time" value={d.at} onChange={(e) => set("at", e.target.value)} className="num" />
        </Field>
        <Field label={d.at ? "Slot (unused)" : "Else, roughly when"}>
          <select value={d.slot} disabled={Boolean(d.at)} onChange={(e) => set("slot", e.target.value as Slot)} className={selectClass}>
            {SLOTS.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Minutes">
          <Input mono inputMode="numeric" value={d.minutes} onChange={(e) => set("minutes", e.target.value.replace(/[^\d]/g, ""))} />
        </Field>
        <Field label="XP (blank: by time)">
          <Input mono inputMode="numeric" value={d.xp} onChange={(e) => set("xp", e.target.value.replace(/[^\d]/g, ""))} />
        </Field>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Field label="Kind">
          <select value={d.kind} onChange={(e) => set("kind", e.target.value as Kind)} className={selectClass}>
            <option value="task">tick it</option>
            <option value="target">a number to hit</option>
            <option value="score">a score to enter</option>
          </select>
        </Field>
        {d.kind !== "task" ? (
          <>
            <Field label="Number's name">
              <Input value={d.targetLabel} onChange={(e) => set("targetLabel", e.target.value)} placeholder="Calories today" maxLength={80} />
            </Field>
            <Field label="Unit">
              <Input value={d.targetUnit} onChange={(e) => set("targetUnit", e.target.value)} placeholder="kcal" maxLength={20} />
            </Field>
            <Field label={d.kind === "target" ? "At most" : "At least"}>
              <Input mono inputMode="decimal" value={d.kind === "target" ? d.targetMax : d.targetMin} onChange={(e) => (d.kind === "target" ? set("targetMax", e.target.value) : set("targetMin", e.target.value))} placeholder={isKcal ? "from Settings" : ""} />
            </Field>
          </>
        ) : null}
      </div>

      <Field label="Counts toward">
        <select value={d.goalId} onChange={(e) => set("goalId", e.target.value)} className={selectClass}>
          <option value="">no goal</option>
          {goals.map((g) => (
            <option key={g.id} value={g.id}>
              {g.path}
            </option>
          ))}
        </select>
      </Field>

      <div className="flex flex-wrap gap-5 text-sec text-text-2">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={d.onLeave} onChange={(e) => set("onLeave", e.target.checked)} className="h-4 w-4" />
          Still on the list on leave
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={d.active} onChange={(e) => set("active", e.target.checked)} className="h-4 w-4" />
          On
        </label>
      </div>

      <details className="rounded-box border border-border px-3 py-2">
        <summary className="cursor-pointer text-sec text-text-2">Different on some days (a workout split, say)</summary>
        <div className="mt-3 flex flex-col gap-4">
          {d.weekdays.map((day) => {
            const v = d.variants[day] ?? { title: "", minutes: "", steps: "", details: "" };
            return (
              <div key={day} className="flex flex-col gap-2 border-l border-border pl-3">
                <span className="label">{DAY_NAME[day - 1]}</span>
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <Input value={v.title} onChange={(e) => setVariant(day, { title: e.target.value })} placeholder={`Title (else “${d.title || "the title"}”)`} maxLength={160} />
                  <Input mono value={v.minutes} onChange={(e) => setVariant(day, { minutes: e.target.value.replace(/[^\d]/g, "") })} placeholder="min" className="w-20" />
                </div>
                <Textarea rows={1} value={v.steps} onChange={(e) => setVariant(day, { steps: e.target.value })} placeholder="Steps for that day, one per line (else the usual)" />
                <Textarea rows={1} value={v.details} onChange={(e) => setVariant(day, { details: e.target.value })} placeholder="What it is that day (else the usual)" />
              </div>
            );
          })}
        </div>
      </details>

      {error ? <p className="text-sec text-c-danger">{error}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={busy || !d.title.trim() || d.weekdays.length === 0}>
          {busy ? "Saving…" : initial ? "Save" : "Add"}
        </Button>
        <Button type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function RoutineRow({ r, goals }: { r: EditableRoutine; goals: Array<{ id: string; path: string }> }) {
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const confirm = useConfirm();
  const { toast } = useToast();
  const router = useRouter();
  const variantDays = Object.keys(r.variants).length;

  return (
    <li className="rounded-box border border-border bg-surface px-4 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={cn("text-body", r.active ? "text-text" : "text-text-3 line-through")}>{r.title}</p>
          <p className="num mt-0.5 text-[12px] text-text-3">
            {daysText(r.weekdays)} · {r.atMin !== null ? `at ${formatClock(r.atMin)}` : r.kind === "target" ? "all day" : r.slot} · {r.minutes} min
            {variantDays > 0 ? ` · different on ${variantDays} days` : ""}
            {r.onLeave ? " · on leave too" : ""}
          </p>
        </div>
        <div className="flex gap-1.5">
          <Button size="sm" onClick={() => setEditing(!editing)} disabled={pending}>
            Edit
          </Button>
          <Button
            size="sm"
            variant="danger"
            disabled={pending}
            onClick={async () => {
              const ok = await confirm({ title: `Delete ${r.title}?`, detail: "It leaves every day's list from today. Days already done keep it." });
              if (!ok) return;
              start(async () => {
                const result = await deleteRoutine(r.id);
                if (result.error) toast(result.error, "danger");
                else router.refresh();
              });
            }}
          >
            Delete
          </Button>
        </div>
      </div>
      {editing ? (
        <RoutineForm
          initial={r}
          goals={goals}
          busy={pending}
          onCancel={() => setEditing(false)}
          onSave={(f) =>
            start(async () => {
              const result = await saveRoutine(r.id, f);
              if (result.error) toast(result.error, "danger");
              else {
                toast("Saved. Today's list is laid out again.");
                setEditing(false);
                router.refresh();
              }
            })
          }
        />
      ) : null}
    </li>
  );
}

/** Settings → routines: what goes on every day's list, and when. */
export function RoutineEditor({ routines, goals }: { routines: EditableRoutine[]; goals: Array<{ id: string; path: string }> }) {
  const [adding, setAdding] = useState(false);
  const [pending, start] = useTransition();
  const { toast } = useToast();
  const router = useRouter();

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2">
        {routines.map((r) => (
          <RoutineRow key={r.id} r={r} goals={goals} />
        ))}
      </ul>
      {adding ? (
        <RoutineForm
          initial={null}
          goals={goals}
          busy={pending}
          onCancel={() => setAdding(false)}
          onSave={(f) =>
            start(async () => {
              const result = await addRoutine(f);
              if (result.error) toast(result.error, "danger");
              else {
                toast("Added. It is on the list from today.");
                setAdding(false);
                router.refresh();
              }
            })
          }
        />
      ) : (
        <div>
          <Button onClick={() => setAdding(true)}>+ New routine</Button>
        </div>
      )}
    </div>
  );
}
