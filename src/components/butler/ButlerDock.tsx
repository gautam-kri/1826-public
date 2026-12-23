"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { nowIso } from "@/lib/clock";
import { butlerRecent, type ButlerMessageView } from "@/app/butler/actions";
import { ButlerChat, voiceOn } from "@/components/butler/ButlerChat";
import { Orb, type OrbState } from "@/components/butler/Orb";
import { speakMessage, type Speaking } from "@/components/butler/voice";

const SEEN_KEY = "1826.butler.seen";
const POLL_MS = 45_000;

function seen(): string {
  try {
    return window.localStorage.getItem(SEEN_KEY) ?? nowIso();
  } catch {
    return nowIso();
  }
}

function markSeen(iso: string) {
  try {
    window.localStorage.setItem(SEEN_KEY, iso);
  } catch {
    // Not kept: at worst a line is said twice.
  }
}

/**
 * Butler on every page: a small orb in the corner that opens the
 * conversation. A notification from Butler opens the page with ?butler=<id>,
 * and the line is shown and said. While the app is open and visible, new
 * lines Butler volunteers pop up beside the orb and are spoken.
 */
export function ButlerDock() {
  const pathname = usePathname();
  const params = useSearchParams();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<ButlerMessageView[]>([]);
  const [speakId, setSpeakId] = useState<string | null>(null);
  const [pop, setPop] = useState<{ id: string; text: string } | null>(null);
  const [popState, setPopState] = useState<OrbState>("idle");
  const popVoice = useRef<Speaking | null>(null);

  const load = useCallback(async () => {
    try {
      setMessages(await butlerRecent(40));
    } catch {
      // Offline: the sheet opens with what it had.
    }
  }, []);

  // ?butler=<id> from a notification: open, show, say.
  const fromPush = params.get("butler") ?? params.get("m");
  useEffect(() => {
    if (!fromPush) return;
    setSpeakId(fromPush);
    setOpen(true);
    void load();
    const url = new URL(window.location.href);
    url.searchParams.delete("butler");
    if (pathname === "/butler") url.searchParams.delete("m");
    router.replace(`${url.pathname}${url.search}${url.hash}`, { scroll: false });
  }, [fromPush, load, pathname, router]);

  // New lines while the app is open and in view.
  useEffect(() => {
    if (!localStorageReady()) markSeen(nowIso());
    let stopped = false;

    const poll = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const response = await fetch(`/api/butler/inbox?since=${encodeURIComponent(seen())}`, { cache: "no-store" });
        if (!response.ok || stopped) return;
        const { now, lines } = (await response.json()) as { now: string; lines: Array<{ id: string; text: string }> };
        markSeen(now);
        const latest = lines[lines.length - 1];
        if (!latest) return;
        setMessages((m) =>
          m.some((x) => x.id === latest.id)
            ? m
            : [
                ...m,
                {
                  id: latest.id,
                  role: "assistant",
                  content: latest.text,
                  createdAt: now,
                  proactive: true,
                  event: null,
                  actions: [],
                },
              ],
        );
        setPop(latest);
        if (voiceOn()) {
          setPopState("speaking");
          const voice = await speakMessage(latest.id, latest.text);
          popVoice.current = voice;
          await voice.done;
          popVoice.current = null;
          setPopState("idle");
        }
      } catch {
        // Offline; try again next time.
      }
    };

    const id = window.setInterval(poll, POLL_MS);
    const onVisible = () => void poll();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    if (!pop) return;
    const id = window.setTimeout(() => setPop(null), 14_000);
    return () => window.clearTimeout(id);
  }, [pop]);

  if (pathname === "/butler") return null;

  return (
    <>
      {pop && !open ? (
        <button
          type="button"
          onClick={() => {
            popVoice.current?.stop();
            setPop(null);
            setOpen(true);
            void load();
          }}
          className="fixed right-4 bottom-[148px] z-40 flex max-w-[320px] animate-fade-in items-start gap-3 rounded-box border border-border bg-surface p-3 text-left nav:right-6 nav:bottom-24"
        >
          <Orb state={popState} level={() => popVoice.current?.level() ?? 0} size={40} />
          <span className="text-sec text-text">{pop.text}</span>
        </button>
      ) : null}

      {open ? (
        <div className="fixed inset-0 z-50 flex flex-col bg-bg nav:inset-auto nav:right-6 nav:bottom-6 nav:h-[70vh] nav:w-[420px] nav:rounded-box nav:border nav:border-border nav:bg-surface">
          <ButlerChat initial={messages} speakId={speakId} compact onClose={() => setOpen(false)} />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => {
            setSpeakId(null);
            setOpen(true);
            void load();
          }}
          aria-label="Talk to Butler"
          className="fixed right-4 bottom-[84px] z-40 flex size-14 items-center justify-center rounded-box border border-border bg-surface hover:border-text-3 nav:right-6 nav:bottom-6"
        >
          <Orb state="idle" size={44} />
        </button>
      )}
    </>
  );
}

function localStorageReady(): boolean {
  try {
    return window.localStorage.getItem(SEEN_KEY) !== null;
  } catch {
    return true;
  }
}
