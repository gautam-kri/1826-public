"use client";

import { AnimatePresence, motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { formatDay } from "@/lib/engine/dates";
import { addFun, deleteFun, saveFun, setFunDone, type FunFields } from "@/app/fun/actions";
import { fredoka } from "@/components/fun/font";
import { Burst, type BurstHandle } from "@/components/today/Burst";
import { LeaveSheet } from "@/components/today/LeaveSheet";
import { sfx } from "@/components/today/sfx";
import { useConfirm } from "@/components/ui/Confirm";
import { ParseLoader } from "@/components/ui/ParseLoader";
import { readJson } from "@/components/ui/retry";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/cn";
import type { FunPlan } from "@/lib/life/funPlan";

export interface FunLink {
  label: string;
  url: string;
}

export interface FunCardView {
  id: string;
  title: string;
  description: string | null;
  links: FunLink[];
  doneOn: string | null;
  startDay: string | null;
  endDay: string | null;
  note: string | null;
  progress: number;
  leave: boolean;
  kids: FunCardView[];
}

/** Loud on purpose: the one tab that is allowed to be silly. */
const POP = ["#FF8C61", "#F6C453", "#7BD389", "#5CC8E8", "#B78CF2", "#FF6FA5", "#F29E4C", "#62D2B4"];
const TILT = [-1.2, 0.8, -0.5, 1.1, -0.9, 0.6, -1.4, 0.4];

const shortDay = (d: string) => formatDay(d);
const longDay = (d: string) => formatDay(d, { day: "numeric", month: "short", year: "numeric" });

function span(start: string | null, end: string | null): string | null {
  if (!start) return null;
  if (!end || end === start) return longDay(start);
  return `${shortDay(start)} to ${longDay(end)}`;
}

function Wordmark() {
  return (
    <h1 className={cn(fredoka.className, "flex text-[40px] font-bold leading-none nav:text-[52px]")} aria-label="Fun">
      {"FUN".split("").map((ch, i) => (
        <motion.span
          key={i}
          aria-hidden="true"
          initial={{ y: -24, opacity: 0, rotate: -12 }}
          animate={{ y: 0, opacity: 1, rotate: [0, -6, 4, 0][i % 4] }}
          transition={{ delay: 0.08 * i, type: "spring", stiffness: 420, damping: 12 }}
          style={{ color: POP[i * 2] }}
        >
          {ch}
        </motion.span>
      ))}
    </h1>
  );
}

/** The links editor: label and address, as many as he likes. */
function LinksField({ links, onChange }: { links: FunLink[]; onChange: (l: FunLink[]) => void }) {
  return (
    <div className="flex flex-col gap-2">
      {links.map((l, i) => (
        <div key={i} className="flex gap-2">
          <input
            value={l.label}
            onChange={(e) => onChange(links.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))}
            placeholder="Photos"
            className="h-9 w-28 rounded-lg border border-border bg-bg px-2 text-sec text-text"
          />
          <input
            value={l.url}
            onChange={(e) => onChange(links.map((x, k) => (k === i ? { ...x, url: e.target.value } : x)))}
            placeholder="https://photos.app.goo.gl/…"
            className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-bg px-2 text-sec text-text"
          />
          <button type="button" onClick={() => onChange(links.filter((_, k) => k !== i))} className="px-2 text-sec text-text-3 hover:text-c-danger" aria-label="Remove link">
            ×
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...links, { label: "", url: "" }])} className="self-start text-sec text-text-3 hover:text-text">
        + a link (Google Photos album, an Insta reel)
      </button>
    </div>
  );
}

function FunForm({ initial, colour, onSave, onCancel, busy, withDates }: { initial: FunCardView | null; colour: string; onSave: (f: FunFields) => void; onCancel: () => void; busy: boolean; withDates: boolean }) {
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [links, setLinks] = useState<FunLink[]>(initial?.links ?? []);
  const [start, setStart] = useState(initial?.startDay ?? "");
  const [end, setEnd] = useState(initial?.endDay ?? "");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          title,
          description: description || null,
          links: links.filter((l) => l.label.trim() && l.url.trim()).map((l) => ({ label: l.label.trim(), url: l.url.trim() })),
          startDay: start || null,
          endDay: end || null,
        });
      }}
      className="mt-3 flex flex-col gap-3 rounded-xl border-2 border-dashed p-4"
      style={{ borderColor: `${colour}66` }}
    >
      <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Swim with whale sharks" maxLength={160} autoFocus className={cn(fredoka.className, "h-11 rounded-lg border border-border bg-bg px-3 text-[18px] text-text")} />
      <Textarea rows={1} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What it is, where, with whom" maxLength={4000} className="rounded-lg" />
      {withDates ? (
        <div className="flex flex-wrap items-center gap-2 text-sec text-text-3">
          <span>When</span>
          <input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="num h-9 rounded-lg border border-border bg-bg px-2 text-text" />
          <span>to</span>
          <input type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} className="num h-9 rounded-lg border border-border bg-bg px-2 text-text" />
        </div>
      ) : null}
      <LinksField links={links} onChange={setLinks} />
      <div className="flex gap-2">
        <button type="submit" disabled={busy || !title.trim()} className={cn(fredoka.className, "h-10 rounded-full px-5 text-[15px] font-semibold text-bg disabled:opacity-40")} style={{ background: colour }}>
          {busy ? "Saving…" : initial ? "Save" : "Add it"}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className="h-10 rounded-full border border-border px-4 text-sec text-text-2">
          Cancel
        </button>
      </div>
    </form>
  );
}

function Tickbox({ done, colour, onToggle, label, disabled }: { done: boolean; colour: string; onToggle: (el: HTMLElement) => void; label: string; disabled?: boolean }) {
  return (
    <motion.button
      type="button"
      role="checkbox"
      aria-checked={done}
      aria-label={label}
      disabled={disabled}
      whileTap={{ scale: 0.8 }}
      onClick={(e) => onToggle(e.currentTarget)}
      className="relative grid h-6 w-6 shrink-0 place-items-center rounded-full border-2"
      style={{ borderColor: colour, background: done ? colour : "transparent" }}
    >
      <AnimatePresence>
        {done ? (
          <motion.svg key="tick" viewBox="0 0 16 16" className="h-3.5 w-3.5" initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} exit={{ scale: 0 }}>
            <path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="var(--bg)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          </motion.svg>
        ) : null}
      </AnimatePresence>
    </motion.button>
  );
}

/**
 * One sub-thing on a card. A plain one is ticked; one with sub-things of its
 * own (a long list's next tier) opens to show them, with a way to add one.
 */
function SubThing({
  k,
  colour,
  pending,
  onToggle,
  onRemove,
  onAdd,
}: {
  k: FunCardView;
  colour: string;
  pending: boolean;
  onToggle: (target: FunCardView, el: HTMLElement) => void;
  onRemove: (target: FunCardView) => void;
  onAdd: (parentId: string, f: FunFields, done: () => void) => void;
}) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const removeButton = (
    <button type="button" onClick={() => onRemove(k)} className="text-[12px] text-text-3 opacity-0 transition-opacity hover:text-c-danger group-hover:opacity-100 focus:opacity-100" aria-label={`Delete ${k.title}`}>
      ×
    </button>
  );

  if (k.kids.length === 0) {
    return (
      <li className="group flex items-start gap-3">
        <Tickbox done={Boolean(k.doneOn)} colour={colour} label={`${k.title} done`} disabled={pending} onToggle={(el) => onToggle(k, el)} />
        <div className="min-w-0 flex-1">
          <span className={cn("text-sec", k.doneOn ? "text-text-3 line-through decoration-2" : "text-text")} style={k.doneOn ? { textDecorationColor: colour } : undefined}>
            {k.title}
          </span>
          {k.note ? <span className="ml-2 text-[12px] text-text-3">({k.note})</span> : null}
          {k.description ? <p className="text-[12px] text-text-3">{k.description}</p> : null}
          {k.links.length > 0 ? (
            <span className="ml-2">
              {k.links.map((l) => (
                <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className="mr-2 text-[12px] underline underline-offset-2" style={{ color: colour }}>
                  {l.label}
                </a>
              ))}
            </span>
          ) : null}
        </div>
        {removeButton}
      </li>
    );
  }

  const finished = k.kids.filter((c) => c.progress >= 1).length;
  return (
    <li className="flex flex-col">
      <div className="group flex items-start gap-3">
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex min-w-0 flex-1 items-start gap-3 text-left">
          <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border-2" style={{ borderColor: colour, background: k.progress >= 1 ? colour : "transparent" }} aria-hidden="true">
            <svg viewBox="0 0 10 10" className={cn("h-2.5 w-2.5", open && "rotate-90")}>
              <path d="M3 1.5 6.5 5 3 8.5" fill="none" stroke={k.progress >= 1 ? "var(--bg)" : colour} strokeWidth="1.8" />
            </svg>
          </span>
          <span className="min-w-0 flex-1">
            <span className={cn("text-sec", k.progress >= 1 ? "text-text-3" : "text-text")}>{k.title}</span>
            <span className="num ml-2 text-[12px]" style={{ color: colour }}>
              {finished} of {k.kids.length}
            </span>
            {k.description ? <span className="block text-[12px] text-text-3">{k.description}</span> : null}
          </span>
        </button>
        {removeButton}
      </div>
      {open ? (
        <ul className="ml-3 mt-2.5 flex flex-col gap-2.5 border-l-2 pl-4" style={{ borderColor: `${colour}55` }}>
          {k.kids.map((c) => (
            <SubThing key={c.id} k={c} colour={colour} pending={pending} onToggle={onToggle} onRemove={onRemove} onAdd={onAdd} />
          ))}
          <li>
            {adding ? (
              <FunForm initial={null} colour={colour} withDates={false} busy={pending} onCancel={() => setAdding(false)} onSave={(f) => onAdd(k.id, f, () => setAdding(false))} />
            ) : (
              <button type="button" className="text-[13px] text-text-3 hover:text-text" onClick={() => setAdding(true)}>
                + add one to {k.title}
              </button>
            )}
          </li>
        </ul>
      ) : null}
    </li>
  );
}

function Card({
  item,
  index,
  onCelebrate,
  onLeave,
}: {
  item: FunCardView;
  index: number;
  onCelebrate: (el: HTMLElement, colour: string, big: boolean) => void;
  onLeave: (id: string) => void;
}) {
  const colour = POP[index % POP.length];
  const [mode, setMode] = useState<"none" | "edit" | "add">("none");
  const [pending, start] = useTransition();
  const confirm = useConfirm();
  const { toast } = useToast();
  const router = useRouter();
  const done = Boolean(item.doneOn);
  const pct = Math.round(item.progress * 100);
  const when = span(item.startDay, item.endDay);

  function run(action: () => Promise<{ error?: string }>, after?: () => void) {
    start(async () => {
      const result = await action();
      if (result.error) toast(result.error, "danger");
      else {
        after?.();
        setMode("none");
        router.refresh();
      }
    });
  }

  function toggle(target: FunCardView, el: HTMLElement) {
    const next = !target.doneOn;
    if (next) {
      onCelebrate(el, colour, target.id === item.id);
      sfx[target.id === item.id ? "clear" : "tick"]();
    } else sfx.untick();
    run(() => setFunDone(target.id, next));
  }

  async function remove(target: FunCardView) {
    const ok = await confirm({
      title: `Delete ${target.title}?`,
      detail: target.kids.length > 0 ? `Its ${target.kids.length} sub-things go with it.` : "It leaves the Fun tab.",
    });
    if (ok) run(() => deleteFun(target.id));
  }

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 24, rotate: 0 }}
      animate={{ opacity: 1, y: 0, rotate: TILT[index % TILT.length] }}
      whileHover={{ rotate: 0, scale: 1.01 }}
      transition={{ type: "spring", stiffness: 300, damping: 22, delay: Math.min(0.5, index * 0.04) }}
      className="relative rounded-2xl border-2 p-5"
      style={{ borderColor: `${colour}aa`, background: `color-mix(in srgb, ${colour} 8%, var(--surface))` }}
    >
      {done ? (
        <motion.div
          initial={{ scale: 2.2, opacity: 0, rotate: -30 }}
          animate={{ scale: 1, opacity: 1, rotate: -10 }}
          transition={{ type: "spring", stiffness: 380, damping: 14, delay: 0.2 }}
          className={cn(fredoka.className, "pointer-events-none absolute right-4 top-3 rounded-lg border-[3px] px-2 py-0.5 text-[15px] font-bold tracking-widest")}
          style={{ borderColor: colour, color: colour }}
        >
          DONE
        </motion.div>
      ) : item.kids.length > 0 ? (
        <span className={cn(fredoka.className, "absolute right-5 top-4 text-[26px] font-bold leading-none")} style={{ color: colour }}>
          {pct}%
        </span>
      ) : null}

      <div className="flex items-start gap-3 pr-20">
        {item.kids.length === 0 ? <Tickbox done={done} colour={colour} label={`${item.title} done`} disabled={pending} onToggle={(el) => toggle(item, el)} /> : null}
        <div className="min-w-0">
          <h3 className={cn(fredoka.className, "text-[22px] font-semibold leading-tight text-text")}>{item.title}</h3>
          {when ? (
            <p className="num mt-1 text-[12px]" style={{ color: colour }}>
              {when}
              {item.leave ? " · lore days" : ""}
            </p>
          ) : done && item.doneOn ? (
            <p className="num mt-1 text-[12px] text-text-3">{longDay(item.doneOn)}</p>
          ) : null}
        </div>
      </div>

      {item.description ? <p className="mt-3 text-sec leading-relaxed text-text-2">{item.description}</p> : null}
      {item.note ? <p className={cn(fredoka.className, "mt-2 text-sec")} style={{ color: colour }}>({item.note})</p> : null}

      {item.links.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {item.links.map((l) => (
            <a key={l.url} href={l.url} target="_blank" rel="noopener noreferrer" className={cn(fredoka.className, "rounded-full border-2 px-3 py-1 text-[13px] font-medium text-text transition-transform hover:-translate-y-0.5")} style={{ borderColor: colour }}>
              {l.label} ↗
            </a>
          ))}
        </div>
      ) : null}

      {item.kids.length > 0 ? (
        <>
          <div className="mt-4 h-3 overflow-hidden rounded-full bg-bg">
            <motion.div className="h-full rounded-full" style={{ background: colour }} initial={{ width: 0 }} animate={{ width: `${Math.max(pct > 0 ? 4 : 0, pct)}%` }} transition={{ type: "spring", stiffness: 120, damping: 18 }} />
          </div>
          <ul className="mt-4 flex flex-col gap-2.5">
            {item.kids.map((k) => (
              <SubThing
                key={k.id}
                k={k}
                colour={colour}
                pending={pending}
                onToggle={toggle}
                onRemove={(t) => void remove(t)}
                onAdd={(parentId, f, done) => run(() => addFun(parentId, f), done)}
              />
            ))}
          </ul>
        </>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-text-3">
        {item.kids.length > 0 && !done ? (
          <button type="button" className="hover:text-text" disabled={pending} onClick={(e) => toggle(item, e.currentTarget)}>
            Tick the whole thing
          </button>
        ) : null}
        {done && item.kids.length > 0 ? (
          <button type="button" className="hover:text-text" disabled={pending} onClick={(e) => toggle(item, e.currentTarget)}>
            Not done yet
          </button>
        ) : null}
        <button type="button" className="hover:text-text" onClick={() => setMode(mode === "add" ? "none" : "add")}>
          + a sub-thing
        </button>
        <button type="button" className="hover:text-text" onClick={() => setMode(mode === "edit" ? "none" : "edit")}>
          Edit
        </button>
        {!done ? (
          <button type="button" className="hover:text-text" onClick={() => onLeave(item.id)}>
            Take leave for it
          </button>
        ) : null}
        <button type="button" className="hover:text-c-danger" disabled={pending} onClick={() => void remove(item)}>
          Delete
        </button>
      </div>

      {mode === "edit" ? (
        <FunForm initial={item} colour={colour} withDates busy={pending} onCancel={() => setMode("none")} onSave={(f) => run(() => saveFun(item.id, f))} />
      ) : mode === "add" ? (
        <FunForm initial={null} colour={colour} withDates={false} busy={pending} onCancel={() => setMode("none")} onSave={(f) => run(() => addFun(item.id, f))} />
      ) : null}
    </motion.li>
  );
}

function planLines(plan: FunPlan): string[] {
  const lines: string[] = [];
  const m = plan.main;
  if (m && plan.away && m.startDay && m.endDay) lines.push(`${span(m.startDay, m.endDay)} turn pink: leave for ${m.title}.`);
  if (m) lines.push(m.existingId ? `Ticks ${m.title}.` : `Adds ${m.title}, done.`);
  for (const it of plan.items) {
    if (it.existingId) lines.push(`Ticks ${it.existingTitle ?? it.title}${m ? ` (achieved in ${m.title})` : ""}.`);
    else lines.push(m ? `Adds and ticks ${it.title} under ${m.title}.` : `Adds ${it.title}, done.`);
  }
  if (plan.friendTrip) lines.push("Counts as a trip with friends.");
  return lines;
}

/** "From 9 to 18 May I went north by ferry…": read, shown, then saved. */
function LogBox({ onLogged }: { onLogged: () => void }) {
  const [text, setText] = useState("");
  const [plan, setPlan] = useState<FunPlan | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(commit: boolean) {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/fun/log", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(commit ? { commit: true, plan } : { commit: false, text }),
      });
      const result = await readJson<{ plan: FunPlan; ok: boolean }>(response);
      if (!response.ok) setError(result.error ?? "Could not do that.");
      else if (commit) {
        setPlan(null);
        setText("");
        onLogged();
      } else setPlan(result.plan ?? null);
    } catch {
      setError("Could not reach the server.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-2xl border-2 border-dashed border-[#F6C45399] p-5">
      <p className={cn(fredoka.className, "mb-3 text-[18px] font-semibold text-[#F6C453]")}>Did something fun? Spill it.</p>
      {!plan ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim().length >= 3) void send(false);
          }}
          className="flex flex-col gap-3"
        >
          <Textarea
            rows={2}
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={1500}
            placeholder="from 9 to 18 may I went north by ferry and saw a lighthouse and a night market"
            className="rounded-xl"
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (text.trim().length >= 3) void send(false);
              }
            }}
          />
          {loading ? <ParseLoader label="Reading the lore" /> : null}
          {error ? <p className="text-sec text-c-danger">{error}</p> : null}
          <button type="submit" disabled={loading || text.trim().length < 3} className={cn(fredoka.className, "self-start rounded-full bg-[#F6C453] px-5 py-2 text-[15px] font-semibold text-bg disabled:opacity-40")}>
            Log it
          </button>
        </form>
      ) : (
        <div className="flex flex-col gap-3">
          <ul className="flex flex-col gap-1.5">
            {planLines(plan).map((l, i) => (
              <motion.li key={i} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.08 }} className="text-sec text-text">
                {l}
              </motion.li>
            ))}
          </ul>
          {plan.main?.description ? <p className="text-[13px] italic text-text-3">{plan.main.description}</p> : null}
          {error ? <p className="text-sec text-c-danger">{error}</p> : null}
          <div className="flex gap-2">
            <button type="button" onClick={() => void send(true)} disabled={loading} className={cn(fredoka.className, "rounded-full bg-[#7BD389] px-5 py-2 text-[15px] font-semibold text-bg disabled:opacity-40")}>
              {loading ? "Saving…" : "Do it"}
            </button>
            <button type="button" onClick={() => setPlan(null)} disabled={loading} className="rounded-full border border-border px-4 py-2 text-sec text-text-2">
              Change it
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The Fun tab: one list, finished things on top, part-done next, the rest below. */
export function FunView({
  items,
  completion,
  doneCount,
  loreDays,
  today,
}: {
  items: FunCardView[];
  completion: number;
  doneCount: number;
  loreDays: number;
  today: string;
}) {
  const burst = useRef<BurstHandle>(null);
  const [adding, setAdding] = useState(false);
  const [leaveFor, setLeaveFor] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const { toast } = useToast();
  const router = useRouter();

  function celebrate(el: HTMLElement, colour: string, big: boolean) {
    const r = el.getBoundingClientRect();
    burst.current?.burst(r.left + r.width / 2, r.top + r.height / 2, { colours: [colour, ...POP], count: big ? 90 : 36, power: big ? 1.4 : 1 });
    if (big) burst.current?.rain(POP, 1.6);
  }

  const todo = items.filter((i) => !i.doneOn).map((i) => ({ id: i.id, title: i.title }));

  return (
    <div>
      <Burst ref={burst} />
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <Wordmark />
        <p className={cn(fredoka.className, "text-[15px] text-text-2")}>
          <span className="text-[#7BD389]">{Math.round(completion * 100)}% maxed</span> · <span className="text-[#5CC8E8]">{doneCount} done</span> · <span className="text-[#FF6FA5]">{loreDays} lore days</span>
        </p>
      </header>

      <div className="mb-8">
        <LogBox
          onLogged={() => {
            burst.current?.rain(POP, 1.8);
            sfx.clear();
            toast("Logged. The lore grows.");
            router.refresh();
          }}
        />
      </div>

      <div className="mb-6">
        {adding ? (
          <FunForm
            initial={null}
            colour={POP[items.length % POP.length]}
            withDates
            busy={pending}
            onCancel={() => setAdding(false)}
            onSave={(f) =>
              start(async () => {
                const result = await addFun(null, f);
                if (result.error) toast(result.error, "danger");
                else {
                  setAdding(false);
                  router.refresh();
                }
              })
            }
          />
        ) : (
          <motion.button type="button" whileHover={{ rotate: -2, scale: 1.03 }} whileTap={{ scale: 0.95 }} onClick={() => setAdding(true)} className={cn(fredoka.className, "rounded-full border-2 border-[#B78CF2] px-5 py-2 text-[15px] font-semibold text-[#B78CF2]")}>
            + Something to do before the last day
          </motion.button>
        )}
      </div>

      {items.length === 0 ? (
        <p className={cn(fredoka.className, "text-[18px] text-text-3")}>Nothing yet. Life needs lore: add the first thing.</p>
      ) : (
        // items-start: each card as tall as its own content, not stretched to the tallest in its row.
        <ul className="grid grid-cols-1 items-start gap-5 nav:grid-cols-2">
          {items.map((item, i) => (
            <Card key={item.id} item={item} index={i} onCelebrate={celebrate} onLeave={(id) => setLeaveFor(id)} />
          ))}
        </ul>
      )}

      <LeaveSheet
        open={leaveFor !== null}
        funTodo={todo}
        today={today}
        initialReason={leaveFor ?? undefined}
        onClose={() => setLeaveFor(null)}
        onTaken={() => router.refresh()}
      />
    </div>
  );
}
