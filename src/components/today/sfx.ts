"use client";

/**
 * Small synthesised sounds for the game: a tick, a crit, a chest, a cleared
 * day, a level. No audio files: a few oscillators through a gentle envelope,
 * quiet enough not to be annoying the hundredth time.
 */

let ctx: AudioContext | null = null;
let enabled = true;

export function setSoundEnabled(on: boolean) {
  enabled = on;
}

function audio(): AudioContext | null {
  if (!enabled || typeof window === "undefined") return null;
  try {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx ??= new Ctor();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, at: number, length: number, gain = 0.06, type: OscillatorType = "triangle") {
  const a = audio();
  if (!a) return;
  const osc = a.createOscillator();
  const env = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, a.currentTime + at);
  env.gain.setValueAtTime(0, a.currentTime + at);
  env.gain.linearRampToValueAtTime(gain, a.currentTime + at + 0.01);
  env.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + at + length);
  osc.connect(env).connect(a.destination);
  osc.start(a.currentTime + at);
  osc.stop(a.currentTime + at + length + 0.02);
}

function buzz(ms: number | number[]) {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // No vibration here.
  }
}

export const sfx = {
  tick() {
    tone(660, 0, 0.09);
    tone(990, 0.06, 0.12);
    buzz(12);
  },
  untick() {
    tone(440, 0, 0.08, 0.04);
  },
  crit() {
    tone(784, 0, 0.1, 0.07, "square");
    tone(1175, 0.07, 0.1, 0.07, "square");
    tone(1568, 0.14, 0.22, 0.06, "square");
    buzz([20, 40, 30]);
  },
  chest() {
    [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.07, 0.18, 0.06));
    buzz([15, 30, 15]);
  },
  clear() {
    [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => tone(f, i * 0.09, 0.3, 0.07));
    buzz([30, 50, 30, 50, 60]);
  },
  level() {
    [392, 523, 659, 784].forEach((f, i) => tone(f, i * 0.12, 0.35, 0.07, "sawtooth"));
    buzz([40, 40, 80]);
  },
  miss() {
    tone(330, 0, 0.18, 0.05, "sine");
    tone(247, 0.12, 0.25, 0.05, "sine");
  },
};
