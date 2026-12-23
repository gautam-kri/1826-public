"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { CURRENCY, LOCALE } from "@/config/owner";
import { addClass, addMemory, clearConversation, deleteClass, deleteMemory, pinMemory, saveButlerSettings } from "@/app/butler/actions";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/Confirm";
import { Input } from "@/components/ui/Input";
import { retrySave } from "@/components/ui/retry";
import { Select } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toast";
import { formatClock, parseClock } from "@/lib/engine/dates";

function useAct() {
  const router = useRouter();
  const { toast } = useToast();
  const [pending, start] = useTransition();
  function act(action: () => Promise<{ error?: string }>, after?: () => void) {
    start(async () => {
      const result = await retrySave(action);
      if (result.error) toast(result.error, "danger");
      else after?.();
      router.refresh();
    });
  }
  return { pending, act };
}

/** Clear the conversation from view; it asks first. */
export function ClearConversation() {
  const confirm = useConfirm();
  const { pending, act } = useAct();
  return (
    <Button
      size="sm"
      disabled={pending}
      onClick={async () => {
        const ok = await confirm({
          title: "Clear the conversation?",
          detail: "It disappears from here and from what Butler reads. Nothing is deleted: the export keeps every message, and what he remembers stays.",
          confirmLabel: "Clear",
        });
        if (ok) act(clearConversation);
      }}
    >
      Clear the conversation
    </Button>
  );
}

const KIND_LABEL = {
  instruction: "instruction",
  fact: "fact",
  preference: "preference",
  person: "person",
  event: "date",
} as const;

export interface MemoryRow {
  id: string;
  kind: keyof typeof KIND_LABEL;
  content: string;
  pinned: boolean;
}

/** What Butler remembers: instructions first. Pin to always include; delete to forget. */
export function MemoryList({ memories }: { memories: MemoryRow[] }) {
  const { pending, act } = useAct();
  const confirm = useConfirm();
  const [draft, setDraft] = useState<{ kind: MemoryRow["kind"]; content: string }>({ kind: "instruction", content: "" });

  return (
    <section>
      <p className="label mb-3">what butler remembers</p>
      {memories.length === 0 ? (
        <p className="text-sec text-text-3">Nothing yet. Tell Butler what to remember, or anything about yourself.</p>
      ) : (
        <ul className="flex flex-col">
          {memories.map((m) => (
            <li key={m.id} className="flex items-start gap-3 border-t border-border py-2 first:border-t-0">
              <span className="label w-20 shrink-0 pt-0.5">{KIND_LABEL[m.kind]}</span>
              <span className="min-w-0 flex-1 text-sec text-text">{m.content}</span>
              <Button size="sm" disabled={pending} onClick={() => act(() => pinMemory(m.id, !m.pinned))}>
                {m.pinned ? "Pinned" : "Pin"}
              </Button>
              <Button
                size="sm"
                variant="danger"
                className="w-8 px-0"
                disabled={pending}
                aria-label="Forget this"
                onClick={async () => {
                  if (await confirm({ title: "Forget this?", detail: m.content, confirmLabel: "Forget" })) act(() => deleteMemory(m.id));
                }}
              >
                ×
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          act(() => addMemory(draft), () => setDraft({ ...draft, content: "" }));
        }}
      >
        <span className="w-36">
          <Select
            className="h-8 py-1 text-sec"
            value={draft.kind}
            onChange={(e) => setDraft({ ...draft, kind: e.target.value as MemoryRow["kind"] })}
          >
            {Object.entries(KIND_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </span>
        <span className="min-w-0 flex-1">
          <Input
            className="h-8 py-1 text-sec"
            placeholder="Never talk to me during class"
            value={draft.content}
            onChange={(e) => setDraft({ ...draft, content: e.target.value })}
          />
        </span>
        <Button size="sm" type="submit" disabled={pending || draft.content.trim().length < 3}>
          Add
        </Button>
      </form>
    </section>
  );
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export interface ClassRow {
  id: string;
  course: string;
  title: string | null;
  room: string | null;
  weekday: number;
  startMin: number;
  endMin: number;
}

export interface AttendanceRow {
  course: string;
  attended: number;
  held: number;
  percent: number | null;
  canMiss: number;
  mustAttend: number;
}

/** The week's classes, which Butler reminds about, and attendance against the line. */
export function Timetable({ classes, attendance, minPct }: { classes: ClassRow[]; attendance: AttendanceRow[]; minPct: number }) {
  const { pending, act } = useAct();
  const confirm = useConfirm();
  const [draft, setDraft] = useState({ course: "", room: "", weekday: 1, start: "09:00", end: "10:00" });

  return (
    <section>
      <p className="label mb-3">timetable</p>
      {classes.length === 0 ? (
        <p className="text-sec text-text-3">
          No classes yet. Add them here, or tell Butler your timetable in one go. It reminds you ten minutes before each
          class and asks afterwards whether you went.
        </p>
      ) : (
        <ul className="flex flex-col">
          {[...classes]
            .sort((a, b) => a.weekday - b.weekday || a.startMin - b.startMin)
            .map((c) => (
              <li key={c.id} className="flex items-baseline gap-3 border-t border-border py-1.5 first:border-t-0">
                <span className="num w-10 shrink-0 text-sec text-text-3">{WEEKDAYS[c.weekday - 1]}</span>
                <span className="num w-28 shrink-0 text-sec text-text-2">
                  {formatClock(c.startMin)}–{formatClock(c.endMin)}
                </span>
                <span className="min-w-0 flex-1 truncate text-sec text-text">
                  {c.course}
                  {c.title ? <span className="text-text-3"> · {c.title}</span> : null}
                  {c.room ? <span className="text-text-3"> · {c.room}</span> : null}
                </span>
                <Button
                  size="sm"
                  variant="danger"
                  className="w-8 px-0"
                  disabled={pending}
                  aria-label={`Remove ${c.course}`}
                  onClick={async () => {
                    if (await confirm({ title: "Remove this class?", detail: `${c.course}, ${WEEKDAYS[c.weekday - 1]} ${formatClock(c.startMin)}`, confirmLabel: "Remove" }))
                      act(() => deleteClass(c.id));
                  }}
                >
                  ×
                </Button>
              </li>
            ))}
        </ul>
      )}

      <form
        className="mt-3 flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const startMin = parseClock(draft.start);
          const endMin = parseClock(draft.end, true);
          if (startMin === null || endMin === null) return;
          act(
            () => addClass({ course: draft.course, room: draft.room, weekday: draft.weekday, startMin, endMin }),
            () => setDraft({ ...draft, course: "", room: "" }),
          );
        }}
      >
        <span className="w-28">
          <Input className="h-8 py-1 text-sec" placeholder="MA 203" value={draft.course} onChange={(e) => setDraft({ ...draft, course: e.target.value })} />
        </span>
        <span className="w-24">
          <Select className="h-8 py-1 text-sec" value={draft.weekday} onChange={(e) => setDraft({ ...draft, weekday: Number(e.target.value) })}>
            {WEEKDAYS.map((d, i) => (
              <option key={d} value={i + 1}>
                {d}
              </option>
            ))}
          </Select>
        </span>
        <span className="w-28">
          <Input type="time" mono className="h-8 py-1 text-sec" value={draft.start} onChange={(e) => setDraft({ ...draft, start: e.target.value })} />
        </span>
        <span className="w-28">
          <Input type="time" mono className="h-8 py-1 text-sec" value={draft.end} onChange={(e) => setDraft({ ...draft, end: e.target.value })} />
        </span>
        <span className="w-28">
          <Input className="h-8 py-1 text-sec" placeholder="room" value={draft.room} onChange={(e) => setDraft({ ...draft, room: e.target.value })} />
        </span>
        <Button size="sm" type="submit" disabled={pending || !draft.course.trim()}>
          Add
        </Button>
      </form>

      {attendance.length > 0 ? (
        <div className="mt-6">
          <p className="label mb-2">attendance · line {minPct}%</p>
          <ul className="flex flex-col">
            {attendance.map((a) => (
              <li key={a.course} className="flex items-baseline gap-3 border-t border-border py-1.5 first:border-t-0">
                <span className="w-28 shrink-0 text-sec text-text">{a.course}</span>
                <span className="num w-24 shrink-0 text-sec text-text-2">
                  {a.attended}/{a.held}
                  {a.percent !== null ? ` · ${a.percent.toFixed(0)}%` : ""}
                </span>
                <span className={a.mustAttend > 0 ? "text-sec text-c-warn" : "text-sec text-text-3"}>
                  {a.mustAttend > 0 ? `attend the next ${a.mustAttend}` : `can miss ${a.canMiss}`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

export interface ButlerSettingsValue {
  enabled: boolean;
  nudgesPerDay: number;
  cap: number;
  voice: boolean;
  attendanceMinPct: number;
}

export function ButlerSettings({ initial, spent, claude }: { initial: ButlerSettingsValue; spent: number; claude: boolean }) {
  const { pending, act } = useAct();
  const [value, setValue] = useState(initial);
  const dirty = JSON.stringify(value) !== JSON.stringify(initial);

  return (
    <section>
      <p className="label mb-3">butler</p>
      <p className="mb-4 text-sec text-text-2">
        This month: <span className="num">{CURRENCY.symbol}{spent.toFixed(2)}</span> of{" "}
        <span className="num">{CURRENCY.symbol}{value.cap.toLocaleString(LOCALE)}</span>
        {claude ? ". Past the cap Butler thinks with Gemini instead." : ". No Claude key set, so Butler thinks with Gemini, if that key is set."}
      </p>
      <div className="flex flex-col gap-3">
        <label className="flex items-center gap-3 text-sec text-text-2">
          <input type="checkbox" className="size-4 accent-[var(--text-2)]" checked={value.enabled} onChange={(e) => setValue({ ...value, enabled: e.target.checked })} />
          Butler speaks up on his own (the briefings, reminders and classes)
        </label>
        <label className="flex items-center gap-3 text-sec text-text-2">
          <input type="checkbox" className="size-4 accent-[var(--text-2)]" checked={value.voice} onChange={(e) => setValue({ ...value, voice: e.target.checked })} />
          Spoken aloud
        </label>
        <label className="flex flex-wrap items-center gap-3 text-sec text-text-2">
          <span className="w-20">
            <Input mono type="number" min={0} max={60} className="h-8 py-1 text-sec" value={value.nudgesPerDay} onChange={(e) => setValue({ ...value, nudgesPerDay: Number(e.target.value) || 0 })} />
          </span>
          unprompted lines a day at most (reminders you set and deadlines always come through)
        </label>
        <label className="flex flex-wrap items-center gap-3 text-sec text-text-2">
          <span className="w-24">
            <Input mono type="number" min={0} max={500} step={1} className="h-8 py-1 text-sec" value={value.cap} onChange={(e) => setValue({ ...value, cap: Number(e.target.value) || 0 })} />
          </span>
          {CURRENCY.words} a month for Claude
        </label>
        <label className="flex flex-wrap items-center gap-3 text-sec text-text-2">
          <span className="w-20">
            <Input mono type="number" min={0} max={100} className="h-8 py-1 text-sec" value={value.attendanceMinPct} onChange={(e) => setValue({ ...value, attendanceMinPct: Number(e.target.value) || 0 })} />
          </span>
          % attendance line: how many classes can be missed
        </label>
        {dirty ? (
          <div>
            <Button size="sm" variant="primary" disabled={pending} onClick={() => act(() => saveButlerSettings(value))}>
              Save
            </Button>
          </div>
        ) : null}
      </div>
    </section>
  );
}
