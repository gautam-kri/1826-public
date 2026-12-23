"use client";

import { useCallback, useEffect, useRef, useState, type SetStateAction } from "react";

/**
 * State kept on this device until it is saved or thrown away: the journal,
 * meal and expense notes and the proposals parsed from them. A save that fails,
 * a page that crashes or an app that is closed loses none of it; the next time
 * the page opens it is there, ready to save.
 */

const PREFIX = "1826.draft.";

interface DraftOptions<T> {
  /** The state when there is nothing to keep. Reaching it removes the stored copy. */
  empty: T;
  isEmpty: (value: T) => boolean;
  /** What was stored, checked, or null to drop it. */
  revive: (stored: unknown) => T | null;
}

/**
 * Like `useState`, mirrored to localStorage under `key`. Returns the value, its
 * setter, and whether what is showing was brought back from an earlier visit.
 * The stored copy is read after mounting, since the server has no storage.
 */
export function useDraft<T>(key: string, { empty, isEmpty, revive }: DraftOptions<T>) {
  const options = useRef({ empty, isEmpty, revive });
  useEffect(() => {
    options.current = { empty, isEmpty, revive };
  });

  const [state, setState] = useState<{ key: string | null; value: T; restored: boolean }>({
    key: null,
    value: empty,
    restored: false,
  });

  useEffect(() => {
    const { empty: blank, isEmpty: nothing, revive: check } = options.current;
    const stored = read(PREFIX + key);
    const value = stored === null ? null : check(stored);
    setState({ key, value: value ?? blank, restored: value !== null && !nothing(value) });
  }, [key]);

  useEffect(() => {
    if (state.key === null) return;
    write(PREFIX + state.key, options.current.isEmpty(state.value) ? null : state.value);
  }, [state]);

  const setValue = useCallback((next: SetStateAction<T>) => {
    setState((current) => {
      const value = typeof next === "function" ? (next as (previous: T) => T)(current.value) : next;
      return { ...current, value, restored: current.restored && !options.current.isEmpty(value) };
    });
  }, []);

  const ready = state.key === key;
  return [ready ? state.value : empty, setValue, ready && state.restored] as const;
}

function read(name: string): unknown {
  try {
    const raw = window.localStorage.getItem(name);
    return raw === null ? null : JSON.parse(raw);
  } catch {
    return null;
  }
}

function write(name: string, value: unknown) {
  try {
    if (value === null) window.localStorage.removeItem(name);
    else window.localStorage.setItem(name, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the page still works, it just keeps no copy.
  }
}

/** A random UUID, also where `crypto.randomUUID` is missing (a page not served over https). */
export function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
