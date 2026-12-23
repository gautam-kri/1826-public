"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";

import { addClassic, setEpisodes, setWatched } from "@/app/settings/life-actions";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/cn";

export interface Title {
  id: string;
  title: string;
  kind: "movie" | "series" | "animation";
  year: number | null;
  episodes: number;
  /** Episodes watched, all told. */
  watched: number;
  /** Of those, how many the app logged from ticks. */
  logged: number;
  done: boolean;
}

const KINDS: Array<{ key: Title["kind"]; label: string }> = [
  { key: "movie", label: "Films" },
  { key: "series", label: "Series" },
  { key: "animation", label: "Animation" },
];

function EpisodeInput({ t }: { t: Title }) {
  const [value, setValue] = useState(String(t.watched));
  const [pending, start] = useTransition();
  const { toast } = useToast();
  const router = useRouter();
  const n = Number(value);
  const changed = value.trim() !== "" && Number.isInteger(n) && n !== t.watched;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!changed) return;
        start(async () => {
          const result = await setEpisodes(t.id, Math.min(n, t.episodes), t.logged);
          if (result.error) toast(result.error, "danger");
          else router.refresh();
        });
      }}
      className="flex items-center gap-1.5"
    >
      <input
        value={value}
        onChange={(e) => setValue(e.target.value.replace(/[^\d]/g, ""))}
        inputMode="numeric"
        aria-label={`Episodes of ${t.title} watched`}
        className="num h-8 w-14 rounded-box border border-border bg-surface px-2 text-right text-[13px] text-text"
      />
      <span className="num text-[12px] text-text-3">/ {t.episodes}</span>
      {changed ? (
        <Button size="sm" type="submit" disabled={pending}>
          Save
        </Button>
      ) : null}
    </form>
  );
}

function Row({ t }: { t: Title }) {
  const [pending, start] = useTransition();
  const [done, setDone] = useState(t.done);
  const { toast } = useToast();
  const router = useRouter();
  return (
    <li className="flex flex-wrap items-center gap-3 border-b border-border py-2">
      <label className="flex min-w-0 flex-1 items-center gap-3">
        <input
          type="checkbox"
          checked={done}
          disabled={pending}
          onChange={(e) => {
            const next = e.target.checked;
            setDone(next);
            start(async () => {
              const result = await setWatched(t.id, next);
              if (result.error) {
                setDone(!next);
                toast(result.error, "danger");
              } else router.refresh();
            });
          }}
          className="h-4 w-4 shrink-0 accent-[var(--c-ok)]"
        />
        <span className={cn("min-w-0 truncate text-sec", done ? "text-text-3 line-through" : "text-text")}>
          {t.title} {t.year ? <span className="num text-text-3">{t.year}</span> : null}
        </span>
      </label>
      {t.episodes > 1 && !done ? <EpisodeInput t={t} /> : <span className="num text-[12px] text-text-3">{t.episodes > 1 ? `${t.episodes} ep` : "film"}</span>}
    </li>
  );
}

function AddTitle() {
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState<Title["kind"]>("movie");
  const [year, setYear] = useState("");
  const [episodes, setEpisodes] = useState("1");
  const [pending, start] = useTransition();
  const { toast } = useToast();
  const router = useRouter();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const result = await addClassic({ title, kind, year: year ? Number(year) : null, episodes: Math.max(1, Number(episodes) || 1) });
          if (result.error) toast(result.error, "danger");
          else {
            toast(`${title} added.`);
            setTitle("");
            setYear("");
            setEpisodes("1");
            router.refresh();
          }
        });
      }}
      className="flex flex-wrap items-end gap-2"
    >
      <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title" maxLength={160} className="w-56" />
      <select
        value={kind}
        onChange={(e) => {
          const k = e.target.value as Title["kind"];
          setKind(k);
          if (k === "movie") setEpisodes("1");
        }}
        className="h-10 rounded-box border border-border bg-surface px-2 text-body text-text"
      >
        <option value="movie">film</option>
        <option value="series">series</option>
        <option value="animation">animation</option>
      </select>
      <Input mono value={year} onChange={(e) => setYear(e.target.value.replace(/[^\d]/g, "").slice(0, 4))} placeholder="year" className="w-20" />
      {kind !== "movie" ? <Input mono value={episodes} onChange={(e) => setEpisodes(e.target.value.replace(/[^\d]/g, ""))} placeholder="episodes" className="w-24" /> : null}
      <Button type="submit" disabled={pending || !title.trim()}>
        Add
      </Button>
    </form>
  );
}

/** Settings → watch list: tick what is already seen; log the rest from Today. */
export function WatchList({ titles }: { titles: Title[] }) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<Title["kind"] | "all">("all");
  const [hideDone, setHideDone] = useState(false);
  const shown = useMemo(
    () =>
      titles.filter(
        (t) => (kind === "all" || t.kind === kind) && (!hideDone || !t.done) && (!query || t.title.toLowerCase().includes(query.toLowerCase())),
      ),
    [titles, query, kind, hideDone],
  );
  const doneCount = titles.filter((t) => t.done).length;

  return (
    <div className="flex flex-col gap-6">
      <p className="num text-sec text-text-2">
        {doneCount} of {titles.length} watched
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a title" className="w-52" />
        {(["all", "movie", "series", "animation"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            className={cn("h-9 rounded-box border px-3 text-sec", kind === k ? "border-text-2 text-text" : "border-border text-text-3 hover:text-text-2")}
          >
            {k === "all" ? "all" : KINDS.find((x) => x.key === k)!.label.toLowerCase()}
          </button>
        ))}
        <label className="ml-2 flex items-center gap-2 text-sec text-text-3">
          <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.target.checked)} className="h-4 w-4" />
          hide watched
        </label>
      </div>
      {KINDS.map((k) => {
        const list = shown.filter((t) => t.kind === k.key);
        if (list.length === 0) return null;
        return (
          <section key={k.key}>
            <p className="label mb-1">
              {k.label} · {titles.filter((t) => t.kind === k.key && t.done).length} of {titles.filter((t) => t.kind === k.key).length}
            </p>
            <ul className="grid grid-cols-1 gap-x-8 nav:grid-cols-2">
              {list.map((t) => (
                <Row key={t.id} t={t} />
              ))}
            </ul>
          </section>
        );
      })}
      <section>
        <p className="label mb-2">add a title</p>
        <AddTitle />
      </section>
    </div>
  );
}
