"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { nowIso } from "@/lib/clock";
import type { ButlerMessageView } from "@/app/butler/actions";
import { Orb, type OrbState } from "@/components/butler/Orb";
import { canListen, listen, speakMessage, type Speaking } from "@/components/butler/voice";
import { Button } from "@/components/ui/Button";
import { readJson } from "@/components/ui/retry";
import { Textarea } from "@/components/ui/Textarea";
import { useToast } from "@/components/ui/Toast";
import { cn } from "@/lib/cn";

const VOICE_KEY = "1826.butler.voice";

export function voiceOn(): boolean {
  try {
    return window.localStorage.getItem(VOICE_KEY) !== "off";
  } catch {
    return true;
  }
}

function setVoice(on: boolean) {
  try {
    window.localStorage.setItem(VOICE_KEY, on ? "on" : "off");
  } catch {
    // Not kept; it is on again next time.
  }
}

/**
 * The conversation with Butler: the orb, what has been said, and a box to
 * type into or a microphone to talk into. Used in the dock's sheet and on
 * /butler. Replies are spoken unless the voice is switched off here.
 */
export function ButlerChat({
  initial,
  speakId,
  compact = false,
  onClose,
}: {
  initial: ButlerMessageView[];
  /** A message to say as soon as it is shown (from a notification). */
  speakId?: string | null;
  compact?: boolean;
  onClose?: () => void;
}) {
  const { toast } = useToast();
  const [messages, setMessages] = useState(initial);
  const [text, setText] = useState("");
  const [state, setState] = useState<OrbState>("idle");
  const [voice, setVoiceState] = useState(true);
  const [heard, setHeard] = useState("");
  // Known only in the browser; the server renders without the microphone.
  const [listenable, setListenable] = useState(false);
  const speaking = useRef<Speaking | null>(null);
  const stopListening = useRef<(() => void) | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const spokenFirst = useRef(false);

  useEffect(() => {
    setVoiceState(voiceOn());
    setListenable(canListen());
  }, []);
  useEffect(() => {
    setMessages(initial);
  }, [initial]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, state]);

  const say = useCallback(async (id: string, words: string) => {
    if (!voiceOn()) return;
    speaking.current?.stop();
    setState("speaking");
    try {
      const s = await speakMessage(id, words);
      speaking.current = s;
      await s.done;
    } finally {
      speaking.current = null;
      setState((current) => (current === "speaking" ? "idle" : current));
    }
  }, []);

  // A line opened from a notification is said straight away.
  useEffect(() => {
    if (!speakId || spokenFirst.current) return;
    const message = initial.find((m) => m.id === speakId);
    if (!message) return;
    spokenFirst.current = true;
    void say(message.id, message.content);
  }, [speakId, initial, say]);

  useEffect(
    () => () => {
      speaking.current?.stop();
    },
    [],
  );

  async function send(words: string) {
    const clean = words.trim();
    if (!clean || state === "thinking") return;
    speaking.current?.stop();
    setText("");
    setHeard("");
    const mine: ButlerMessageView = {
      id: `local-${Date.now()}`,
      role: "user",
      content: clean,
      createdAt: nowIso(),
      proactive: false,
      event: null,
      actions: [],
    };
    setMessages((m) => [...m, mine]);
    setState("thinking");
    try {
      const response = await fetch("/api/butler/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: clean }),
      });
      const reply = await readJson<{ id: string; text: string; actions: ButlerMessageView["actions"] }>(response);
      if (reply.error || !reply.id || !reply.text) {
        setState("idle");
        toast(reply.error ?? "Butler did not answer. Try again.", "danger");
        return;
      }
      const message: ButlerMessageView = {
        id: reply.id,
        role: "assistant",
        content: reply.text,
        createdAt: nowIso(),
        proactive: false,
        event: null,
        actions: reply.actions ?? [],
      };
      setMessages((m) => [...m, message]);
      setState("idle");
      void say(message.id, message.content);
    } catch {
      setState("idle");
      toast("Could not reach Butler. Try again.", "danger");
    }
  }

  function talk() {
    if (state === "listening") {
      stopListening.current?.();
      return;
    }
    speaking.current?.stop();
    setState("listening");
    setHeard("");
    const session = listen(setHeard);
    stopListening.current = session.stop;
    void session.result.then((words) => {
      stopListening.current = null;
      setState("idle");
      if (words) void send(words);
    });
  }

  async function undo(messageId: string, actionId: string) {
    const response = await fetch("/api/butler/undo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ messageId, actionId }),
    });
    const result = await readJson<{ ok: boolean }>(response);
    if (result.error) {
      toast(result.error, "danger");
      return;
    }
    setMessages((all) =>
      all.map((m) =>
        m.id === messageId ? { ...m, actions: m.actions.map((a) => (a.id === actionId ? { ...a, undone: true } : a)) } : m,
      ),
    );
    toast("Undone.");
  }

  const statusLine =
    state === "listening" ? heard || "Listening…" : state === "thinking" ? "Thinking…" : state === "speaking" ? "Speaking" : null;

  return (
    <div className={cn("flex min-h-0 flex-col", compact ? "h-full" : "")}>
      <div className="flex items-center gap-3 border-b border-border px-4 py-3">
        <Orb state={state} level={() => speaking.current?.level() ?? 0} size={compact ? 52 : 72} />
        <div className="min-w-0 flex-1">
          <p className="text-body text-text">Butler</p>
          <p className="truncate text-sec text-text-3">{statusLine ?? "At your service, sir."}</p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            const next = !voice;
            setVoice(next);
            setVoiceState(next);
            if (!next) speaking.current?.stop();
          }}
          aria-label={voice ? "Stop speaking replies" : "Speak replies"}
        >
          {voice ? "Voice on" : "Voice off"}
        </Button>
        {onClose ? (
          <>
            <a href="/butler" className="text-sec text-text-3 hover:text-text-2">
              More
            </a>
            <Button size="sm" onClick={onClose} aria-label="Close Butler">
              Close
            </Button>
          </>
        ) : null}
      </div>

      <div className={cn("min-h-0 flex-1 overflow-y-auto px-4 py-4", compact ? "" : "max-h-[60vh]")}>
        {messages.length === 0 ? (
          <p className="text-sec text-text-3">
            Ask anything about your day, your goals or your money; tell it what to remember; or just talk. It knows
            everything in 1826.
          </p>
        ) : null}
        <ul className="flex flex-col gap-3">
          {messages.map((m) => (
            <li key={m.id} className={cn("flex flex-col", m.role === "user" ? "items-end" : "items-start")}>
              <div
                className={cn(
                  "max-w-[85%] rounded-box px-3 py-2 text-sec whitespace-pre-line",
                  m.role === "user" ? "bg-surface-2 text-text" : "border border-border text-text",
                  m.proactive && "border-dashed",
                )}
              >
                {m.content}
              </div>
              {m.role === "assistant" ? (
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {m.actions.map((a) => (
                    <span key={a.id} className="flex items-center gap-1 text-[11px] text-text-3">
                      <span className={a.undone ? "line-through" : ""}>{a.summary}</span>
                      {a.undo && !a.undone ? (
                        <button type="button" className="underline hover:text-text-2" onClick={() => void undo(m.id, a.id)}>
                          Undo
                        </button>
                      ) : null}
                    </span>
                  ))}
                  {!m.id.startsWith("local-") ? (
                    <button
                      type="button"
                      className="text-[11px] text-text-3 hover:text-text-2"
                      onClick={() => {
                        if (!voiceOn()) {
                          setVoice(true);
                          setVoiceState(true);
                        }
                        void say(m.id, m.content);
                      }}
                    >
                      Say it
                    </button>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
        <div ref={endRef} />
      </div>

      <form
        className="flex items-end gap-2 border-t border-border px-4 py-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
      >
        <Textarea
          rows={1}
          value={text}
          aria-label="Talk to Butler"
          placeholder="Ask, or tell Butler something"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void send(text);
            }
          }}
        />
        {listenable ? (
          <Button
            variant={state === "listening" ? "primary" : "ghost"}
            onClick={talk}
            aria-label={state === "listening" ? "Stop listening" : "Talk to Butler"}
            className="shrink-0"
          >
            {state === "listening" ? "Stop" : "Talk"}
          </Button>
        ) : null}
        <Button type="submit" variant="primary" disabled={!text.trim() || state === "thinking"} className="shrink-0">
          Send
        </Button>
      </form>
    </div>
  );
}
