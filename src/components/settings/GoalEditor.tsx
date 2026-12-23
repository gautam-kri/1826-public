"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";

import { LAST_DATE } from "@/lib/constants";
import { addGoal, addSubgoals, deleteGoal, moveGoal, saveGoal, setReading, type GoalFields } from "@/app/settings/life-actions";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/Confirm";
import { Input } from "@/components/ui/Input";
import { ParseLoader } from "@/components/ui/ParseLoader";
import { readJson } from "@/components/ui/retry";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/cn";
import type { GoalModel } from "@/lib/db/types";

export interface EditableGoal {
  id: string;
  parentId: string | null;
  category: "main" | "career" | "vault";
  key: string | null;
  title: string;
  tagline: string | null;
  description: string | null;
  quote: string | null;
  model: GoalModel;
  unit: string | null;
  startValue: number | null;
  targetValue: number | null;
  currentValue: number | null;
  estHours: number | null;
  weight: number;
  status: "active" | "reserve" | "paused" | "done";
  endDate: string | null;
  progress: number;
  /** The latest reading of a measured goal. */
  reading: number | null;
  /** Parts kept on their own page (the watch list). */
  hiddenParts: number;
}

const SECTIONS: Array<{ key: EditableGoal["category"]; title: string }> = [
  { key: "main", title: "Main" },
  { key: "career", title: "Career" },
  { key: "vault", title: "Vault" },
];

const MODEL_LABEL: Record<GoalModel, string> = {
  checklist: "made of parts",
  count: "a count",
  metric: "a reading",
  effort: "hours of practice",
  meter: "Desk meter",
  fun: "the Fun tab",
  done: "done or not",
};
const EDITABLE_MODELS: GoalModel[] = ["checklist", "count", "metric", "effort", "done"];

const num = (s: string): number | null => (s.trim() === "" || Number.isNaN(Number(s)) ? null : Number(s));
const str = (n: number | null) => (n === null ? "" : String(n));

type Draft = {
  title: string;
  tagline: string;
  description: string;
  quote: string;
  model: GoalModel;
  unit: string;
  startValue: string;
  targetValue: string;
  currentValue: string;
  estHours: string;
  weight: string;
  status: EditableGoal["status"];
  endDate: string;
};

function draftOf(g: EditableGoal | null, defaultModel: GoalModel): Draft {
  return {
    title: g?.title ?? "",
    tagline: g?.tagline ?? "",
    description: g?.description ?? "",
    quote: g?.quote ?? "",
    model: g?.model ?? defaultModel,
    unit: g?.unit ?? "",
    startValue: str(g?.startValue ?? null),
    targetValue: str(g?.targetValue ?? (g ? null : 1)),
    currentValue: str(g?.currentValue ?? null),
    estHours: str(g?.estHours ?? null),
    weight: String(g?.weight ?? 1),
    status: g?.status ?? "active",
    endDate: g?.endDate ?? "",
  };
}

function fieldsOf(d: Draft): GoalFields {
  return {
    title: d.title,
    tagline: d.tagline || null,
    description: d.description || null,
    quote: d.quote || null,
    model: d.model,
    unit: d.unit || null,
    startValue: num(d.startValue),
    targetValue: num(d.targetValue),
    currentValue: num(d.currentValue),
    estHours: num(d.estHours),
    weight: num(d.weight) ?? 1,
    status: d.status,
    endDate: d.endDate || null,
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

/** One goal's fields, for adding or editing. */
function GoalForm({
  initial,
  top,
  onSave,
  onCancel,
  busy,
  defaultModel = "count",
}: {
  initial: EditableGoal | null;
  top: boolean;
  onSave: (f: GoalFields) => void;
  onCancel: () => void;
  busy: boolean;
  defaultModel?: GoalModel;
}) {
  const [d, setD] = useState<Draft>(draftOf(initial, defaultModel));
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((prev) => ({ ...prev, [k]: v }));
  const fixedModel = initial !== null && (initial.model === "meter" || initial.model === "fun");

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(fieldsOf(d));
      }}
      className="mt-3 flex flex-col gap-4 rounded-box border border-border bg-bg p-4"
    >
      <Field label="Title">
        <Input value={d.title} onChange={(e) => set("title", e.target.value)} maxLength={160} autoFocus />
      </Field>
      <Field label="One line on why">
        <Input value={d.tagline} onChange={(e) => set("tagline", e.target.value)} maxLength={300} />
      </Field>
      <Field label="Description">
        <Textarea rows={2} value={d.description} onChange={(e) => set("description", e.target.value)} maxLength={4000} />
      </Field>
      {top ? (
        <Field label="Quote">
          <Textarea rows={1} value={d.quote} onChange={(e) => set("quote", e.target.value)} maxLength={600} />
        </Field>
      ) : null}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <Field label="Measured as">
          <select
            value={d.model}
            disabled={fixedModel}
            onChange={(e) => set("model", e.target.value as GoalModel)}
            className="h-10 rounded-box border border-border bg-surface px-2 text-body text-text"
          >
            {(fixedModel ? [d.model] : EDITABLE_MODELS).map((m) => (
              <option key={m} value={m}>
                {MODEL_LABEL[m]}
              </option>
            ))}
          </select>
        </Field>
        {d.model === "count" || d.model === "metric" ? (
          <Field label="Unit">
            <Input value={d.unit} onChange={(e) => set("unit", e.target.value)} maxLength={40} placeholder={d.model === "metric" ? "Elo" : "videos"} />
          </Field>
        ) : null}
        {d.model === "metric" ? (
          <Field label="From">
            <Input mono inputMode="decimal" value={d.startValue} onChange={(e) => set("startValue", e.target.value)} />
          </Field>
        ) : null}
        {d.model === "count" || d.model === "metric" ? (
          <Field label="Target">
            <Input mono inputMode="decimal" value={d.targetValue} onChange={(e) => set("targetValue", e.target.value)} />
          </Field>
        ) : null}
        {d.model === "count" ? (
          <Field label="Done before 1826 counted">
            <Input mono inputMode="decimal" value={d.currentValue} onChange={(e) => set("currentValue", e.target.value)} />
          </Field>
        ) : null}
        {d.model === "effort" ? (
          <Field label="Hours already in">
            <Input mono inputMode="decimal" value={d.currentValue} onChange={(e) => set("currentValue", e.target.value)} />
          </Field>
        ) : null}
        {d.model !== "meter" && d.model !== "fun" ? (
          <Field label="Hours it takes">
            <Input mono inputMode="decimal" value={d.estHours} onChange={(e) => set("estHours", e.target.value)} />
          </Field>
        ) : null}
        {!top ? (
          <Field label="Share of its goal">
            <Input mono inputMode="decimal" value={d.weight} onChange={(e) => set("weight", e.target.value)} />
          </Field>
        ) : null}
        <Field label="Status">
          <select value={d.status} onChange={(e) => set("status", e.target.value as Draft["status"])} className="h-10 rounded-box border border-border bg-surface px-2 text-body text-text">
            <option value="active">active</option>
            <option value="reserve">in reserve</option>
            <option value="paused">paused</option>
            <option value="done">done</option>
          </select>
        </Field>
        <Field label="Due">
          <Input type="date" max={LAST_DATE} value={d.endDate} onChange={(e) => set("endDate", e.target.value)} className="num" />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={busy || !d.title.trim()}>
          {busy ? "Saving…" : initial ? "Save" : "Add"}
        </Button>
        <Button type="button" onClick={onCancel} disabled={busy}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

interface Proposal {
  keep: boolean;
  title: string;
  model: "count" | "effort" | "metric";
  unit: string | null;
  target: number | null;
  estHours: number | null;
  weight: number;
}

/** Subgoals proposed by the model, edited and kept. */
function Breakdown({ goal, onDone }: { goal: EditableGoal; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState<Proposal[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { toast } = useToast();
  const router = useRouter();

  async function ask() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/settings/breakdown", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ goalId: goal.id, note }),
      });
      const result = await readJson<{ children: Omit<Proposal, "keep">[] }>(response);
      if (!response.ok || !result.children) setError(result.error ?? "Could not break it down.");
      else setRows(result.children.map((c) => ({ ...c, keep: true })));
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }

  function save() {
    const kept = (rows ?? []).filter((r) => r.keep && r.title.trim());
    if (kept.length === 0) return;
    start(async () => {
      const result = await addSubgoals(
        goal.id,
        kept.map((r) => ({ title: r.title, model: r.model, unit: r.unit, target: r.target, estHours: r.estHours, weight: r.weight })),
      );
      if (result.error) toast(result.error, "danger");
      else {
        toast(`${kept.length} parts added.`);
        router.refresh();
        onDone();
      }
    });
  }

  const update = (i: number, patch: Partial<Proposal>) => setRows((prev) => (prev ?? []).map((r, k) => (k === i ? { ...r, ...patch } : r)));

  return (
    <div className="mt-3 flex flex-col gap-3 rounded-box border border-border bg-bg p-4">
      {!rows ? (
        <>
          <Field label="Anything it should know (optional)">
            <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={600} placeholder="I already have the domain" />
          </Field>
          {loading ? <ParseLoader label="Breaking it down" /> : null}
          {error ? <p className="text-sec text-c-danger">{error}</p> : null}
          <div className="flex gap-2">
            <Button variant="primary" onClick={() => void ask()} disabled={loading}>
              Break it down
            </Button>
            <Button onClick={onDone} disabled={loading}>
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <>
          <ul className="flex flex-col gap-2">
            {rows.map((r, i) => (
              <li key={i} className={cn("grid grid-cols-[auto_1fr] items-start gap-3", !r.keep && "opacity-50")}>
                <input type="checkbox" checked={r.keep} onChange={(e) => update(i, { keep: e.target.checked })} className="mt-3 h-4 w-4" aria-label="Keep" />
                <div className="flex flex-col gap-2">
                  <Input value={r.title} onChange={(e) => update(i, { title: e.target.value })} maxLength={160} />
                  <div className="flex flex-wrap gap-2 text-[13px] text-text-3">
                    <select value={r.model} onChange={(e) => update(i, { model: e.target.value as Proposal["model"] })} className="h-8 rounded-box border border-border bg-surface px-2 text-text-2">
                      <option value="count">a count</option>
                      <option value="metric">a reading</option>
                      <option value="effort">hours of practice</option>
                    </select>
                    {r.model !== "effort" ? (
                      <>
                        <input value={str(r.target)} onChange={(e) => update(i, { target: num(e.target.value) })} placeholder="target" className="num h-8 w-20 rounded-box border border-border bg-surface px-2 text-text-2" />
                        <input value={r.unit ?? ""} onChange={(e) => update(i, { unit: e.target.value || null })} placeholder="unit" className="h-8 w-24 rounded-box border border-border bg-surface px-2 text-text-2" />
                      </>
                    ) : null}
                    <input value={str(r.estHours)} onChange={(e) => update(i, { estHours: num(e.target.value) })} placeholder="hours" className="num h-8 w-20 rounded-box border border-border bg-surface px-2 text-text-2" />
                    <span className="self-center">h</span>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button variant="primary" onClick={save} disabled={pending}>
              {pending ? "Adding…" : `Add ${rows.filter((r) => r.keep).length} parts`}
            </Button>
            <Button onClick={() => setRows(null)} disabled={pending}>
              Ask again
            </Button>
            <Button onClick={onDone} disabled={pending}>
              Cancel
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function ReadingInput({ goal }: { goal: EditableGoal }) {
  const [value, setValue] = useState(str(goal.reading));
  const [pending, start] = useTransition();
  const { toast } = useToast();
  const router = useRouter();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const n = num(value);
        if (n === null) return;
        start(async () => {
          const result = await setReading(goal.id, n);
          if (result.error) toast(result.error, "danger");
          else {
            toast("Reading saved.");
            router.refresh();
          }
        });
      }}
      className="mt-2 flex items-center gap-2"
    >
      <span className="text-[13px] text-text-3">Now</span>
      <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" className="num h-8 w-24 rounded-box border border-border bg-surface px-2 text-sec text-text" aria-label={`Current ${goal.unit ?? "reading"}`} />
      <span className="text-[13px] text-text-3">{goal.unit}</span>
      <Button size="sm" type="submit" disabled={pending || num(value) === null || num(value) === goal.reading}>
        Save
      </Button>
    </form>
  );
}

function GoalRow({ goal, kids, depth }: { goal: EditableGoal; kids: Map<string | null, EditableGoal[]>; depth: number }) {
  const children = kids.get(goal.id) ?? [];
  const [open, setOpen] = useState(depth === 0);
  const [selected, setSelected] = useState(false);
  const [mode, setMode] = useState<"none" | "edit" | "add" | "breakdown">("none");
  const [pending, start] = useTransition();
  const confirm = useConfirm();
  const { toast } = useToast();
  const router = useRouter();

  function run(action: () => Promise<{ error?: string }>, done?: string) {
    start(async () => {
      const result = await action();
      if (result.error) toast(result.error, "danger");
      else {
        if (done) toast(done);
        setMode("none");
        router.refresh();
      }
    });
  }

  async function remove() {
    const total = children.length + goal.hiddenParts;
    const ok = await confirm({
      title: `Delete ${goal.title}?`,
      detail: total > 0 ? `Its ${total} parts go with it, and its history. This cannot be undone.` : "Its history goes with it. This cannot be undone.",
    });
    if (ok) run(() => deleteGoal(goal.id), "Deleted.");
  }

  const canHaveParts = goal.model === "checklist" || children.length === 0;

  return (
    <li className={cn(depth > 0 && "border-l border-border pl-4")}>
      <div className="py-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          {children.length > 0 ? (
            <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="num w-4 text-text-3 hover:text-text">
              {open ? "−" : "+"}
            </button>
          ) : (
            <span className="w-4" />
          )}
          <button
            type="button"
            onClick={() => setSelected(!selected)}
            aria-expanded={selected}
            className={cn("text-left text-body hover:underline hover:underline-offset-4", goal.status === "done" ? "text-text-3 line-through" : "text-text")}
          >
            {goal.title}
          </button>
          <span className="text-[12px] text-text-3">
            {MODEL_LABEL[goal.model]}
            {goal.status !== "active" ? ` · ${goal.status === "reserve" ? "in reserve" : goal.status}` : ""} · <span className="num">{Math.round(goal.progress * 1000) / 10}%</span>
          </span>
        </div>
        <div className={cn("mt-1.5 flex-wrap gap-1.5 pl-7", selected || mode !== "none" ? "flex" : "hidden")}>
          <Button size="sm" onClick={() => setMode(mode === "edit" ? "none" : "edit")} disabled={pending}>
            Edit
          </Button>
          {canHaveParts && goal.model !== "meter" && goal.model !== "fun" ? (
            <>
              <Button size="sm" onClick={() => setMode(mode === "add" ? "none" : "add")} disabled={pending}>
                Add part
              </Button>
              <Button size="sm" onClick={() => setMode(mode === "breakdown" ? "none" : "breakdown")} disabled={pending}>
                Break down
              </Button>
            </>
          ) : null}
          <Button size="sm" onClick={() => run(() => moveGoal(goal.id, -1))} disabled={pending} aria-label="Move up">
            ↑
          </Button>
          <Button size="sm" onClick={() => run(() => moveGoal(goal.id, 1))} disabled={pending} aria-label="Move down">
            ↓
          </Button>
          <Button size="sm" variant="danger" onClick={() => void remove()} disabled={pending}>
            Delete
          </Button>
        </div>
        {goal.model === "metric" ? <div className="pl-7"><ReadingInput goal={goal} /></div> : null}
        {goal.hiddenParts > 0 ? (
          <p className="mt-2 pl-7 text-[13px] text-text-3">
            {goal.hiddenParts} titles: tick them on the <Link href="/settings/watched" className="underline underline-offset-4 hover:text-text-2">watch list</Link>.
          </p>
        ) : null}
        <div className="pl-7">
          {mode === "edit" ? (
            <GoalForm initial={goal} top={goal.parentId === null} busy={pending} onCancel={() => setMode("none")} onSave={(f) => run(() => saveGoal(goal.id, f), "Saved.")} />
          ) : mode === "add" ? (
            <GoalForm initial={null} top={false} busy={pending} onCancel={() => setMode("none")} onSave={(f) => run(() => addGoal(goal.id, goal.category, f), "Added.")} />
          ) : mode === "breakdown" ? (
            <Breakdown goal={goal} onDone={() => setMode("none")} />
          ) : null}
        </div>
      </div>
      <AnimatePresence initial={false}>
        {open && children.length > 0 ? (
          <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="ml-2 overflow-hidden">
            {children.map((c) => (
              <GoalRow key={c.id} goal={c} kids={kids} depth={depth + 1} />
            ))}
          </motion.ul>
        ) : null}
      </AnimatePresence>
    </li>
  );
}

function NewTopGoal({ category }: { category: EditableGoal["category"] }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const { toast } = useToast();
  const router = useRouter();
  return open ? (
    <GoalForm
      initial={null}
      top
      defaultModel="checklist"
      busy={pending}
      onCancel={() => setOpen(false)}
      onSave={(f) =>
        start(async () => {
          const result = await addGoal(null, category, f);
          if (result.error) toast(result.error, "danger");
          else {
            toast("Added. Break it down into parts next.");
            setOpen(false);
            router.refresh();
          }
        })
      }
    />
  ) : (
    <Button size="sm" onClick={() => setOpen(true)}>
      + New goal
    </Button>
  );
}

/** Settings → Goals: the whole tree, editable. The Goals tab only displays it. */
export function GoalEditor({ goals }: { goals: EditableGoal[] }) {
  const kids = useMemo(() => {
    const map = new Map<string | null, EditableGoal[]>();
    const ids = new Set(goals.map((g) => g.id));
    for (const g of goals) {
      const parent = g.parentId && ids.has(g.parentId) ? g.parentId : null;
      map.set(parent, [...(map.get(parent) ?? []), g]);
    }
    return map;
  }, [goals]);
  const top = kids.get(null) ?? [];

  return (
    <div className="flex flex-col gap-10">
      {SECTIONS.map((s) => (
        <section key={s.key}>
          <h2 className="num mb-3 text-[13px] uppercase tracking-[0.3em] text-text-2">{s.title}</h2>
          <ul className="flex flex-col">
            {top
              .filter((g) => g.category === s.key)
              .map((g) => (
                <GoalRow key={g.id} goal={g} kids={kids} depth={0} />
              ))}
          </ul>
          <div className="mt-3">
            <NewTopGoal category={s.key} />
          </div>
        </section>
      ))}
    </div>
  );
}
