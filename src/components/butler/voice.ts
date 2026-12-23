"use client";

import { CURRENCY, LOCALE } from "@/config/owner";
/**
 * Butler's voice and ears in the browser. Speech: the ElevenLabs MP3
 * from /api/butler/speech, measured as it plays so the orb moves with it; when
 * there is none, the device's own British male voice. Listening: the browser's
 * speech recognition (Chrome on Android and desktop).
 */

export interface Speaking {
  /** 0..1, how loud the voice is right now, for the orb. */
  level: () => number;
  stop: () => void;
  done: Promise<void>;
}

let audioContext: AudioContext | null = null;

function context(): AudioContext | null {
  try {
    if (!audioContext) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      audioContext = Ctor ? new Ctor() : null;
    }
    if (audioContext?.state === "suspended") void audioContext.resume();
    return audioContext;
  } catch {
    return null;
  }
}

/** A British man's voice from the device, best first. */
export function britishVoice(): SpeechSynthesisVoice | null {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  const british = voices.filter((v) => /en[-_]GB/i.test(v.lang));
  const male = /george|daniel|arthur|ryan|thomas|oliver|male|gbb|gbd|rjs|uk english male/i;
  return (
    british.find((v) => male.test(v.name) && !/female/i.test(v.name)) ??
    british.find((v) => /google uk english male/i.test(v.name)) ??
    british[0] ??
    voices.find((v) => /^en/i.test(v.lang)) ??
    null
  );
}

function speakWithDevice(text: string): Speaking {
  let speaking = false;
  let started = 0;
  const done = new Promise<void>((resolve) => {
    if (!("speechSynthesis" in window)) {
      resolve();
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text.replace(new RegExp(`${CURRENCY.symbol}\\s?([\\d,.]+)`, "g"), `$1 ${CURRENCY.words}`));
    const voice = britishVoice();
    if (voice) utterance.voice = voice;
    utterance.lang = voice?.lang ?? "en-GB";
    utterance.rate = 0.95;
    utterance.pitch = 0.9;
    utterance.onstart = () => {
      speaking = true;
      started = performance.now();
    };
    utterance.onend = () => {
      speaking = false;
      resolve();
    };
    utterance.onerror = () => {
      speaking = false;
      resolve();
    };
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  });
  return {
    // No way to measure a synthesised voice: a plausible syllable rhythm instead.
    level: () => (speaking ? 0.35 + 0.3 * Math.abs(Math.sin((performance.now() - started) / 95)) : 0),
    stop: () => window.speechSynthesis?.cancel(),
    done,
  };
}

/**
 * Says one Butler message: its recorded voice if there is one, else the
 * device's. Resolves `done` when it has finished or been stopped.
 */
export async function speakMessage(messageId: string, text: string): Promise<Speaking> {
  try {
    const response = await fetch(`/api/butler/speech?m=${messageId}`);
    if (response.status === 200) {
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      const ctx = context();
      let analyser: AnalyserNode | null = null;
      if (ctx) {
        try {
          const source = ctx.createMediaElementSource(audio);
          analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          analyser.connect(ctx.destination);
        } catch {
          analyser = null;
        }
      }
      const data = new Uint8Array(analyser?.frequencyBinCount ?? 0);
      const done = new Promise<void>((resolve) => {
        audio.onended = () => {
          URL.revokeObjectURL(url);
          resolve();
        };
        audio.onerror = () => resolve();
        audio.onpause = () => resolve();
      });
      await audio.play();
      return {
        level: () => {
          if (!analyser) return audio.paused ? 0 : 0.5;
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (const v of data) sum += ((v - 128) / 128) ** 2;
          return Math.min(1, Math.sqrt(sum / data.length) * 3.2);
        },
        stop: () => audio.pause(),
        done,
      };
    }
  } catch {
    // Autoplay refused or offline: the device voice below may still be allowed.
  }
  return speakWithDevice(text);
}

interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
}

export function canListen(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  return Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition);
}

/**
 * Listens for one thing said. `onText` gets the words so far as they come;
 * the promise resolves with the final words (empty if nothing was heard).
 */
export function listen(onText: (text: string) => void): { stop: () => void; result: Promise<string> } {
  const w = window as unknown as { SpeechRecognition?: new () => RecognitionLike; webkitSpeechRecognition?: new () => RecognitionLike };
  const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  if (!Ctor) return { stop: () => {}, result: Promise.resolve("") };

  const recognition = new Ctor();
  recognition.lang = LOCALE;
  recognition.interimResults = true;
  recognition.continuous = false;
  let text = "";

  const result = new Promise<string>((resolve) => {
    recognition.onresult = (event) => {
      text = Array.from(event.results)
        .map((r) => r[0]?.transcript ?? "")
        .join(" ")
        .trim();
      onText(text);
    };
    recognition.onerror = () => resolve(text);
    recognition.onend = () => resolve(text);
  });

  try {
    recognition.start();
  } catch {
    return { stop: () => {}, result: Promise.resolve("") };
  }
  return { stop: () => recognition.stop(), result };
}
