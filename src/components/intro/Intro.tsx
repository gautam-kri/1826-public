"use client";

import { useEffect, useRef, useState } from "react";

import { now as clockNow } from "@/lib/clock";
import { INTRO_FLAG } from "@/components/intro/flag";
import { SIGIL_COLOURS } from "@/components/wallpaper/Sigil";
import { TOTAL_DAYS, YEAR_LENGTHS } from "@/lib/constants";
import { dayIndex, daysLeft } from "@/lib/engine/dates";

/**
 * The opening of the app, once per session.
 *
 * The wallpaper's circle forms: five rings, one for each year, sweep in
 * as dark ticks, and then the days already lived fill in from the
 * top, clockwise, in their colours, while the number in the middle counts
 * down from 1826 to the days actually left. Today flashes white. Then the
 * rings drift outward and fade, the number flies onto the countdown on /now
 * (or lifts away on any other page), and the screen fades to the page
 * underneath. About three and a half seconds; a tap skips to the end, and
 * reduced motion gets the finished circle and a fade.
 */

const COLUMNS = 4;
const STRIP = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "0"];

/** The rings sweep in. */
const FORM_MS = 650;
/** The days lived fill in, and the number counts down with them. */
const FILL_START_MS = 450;
const FILL_MS = 2100;
/** Today's flash before leaving. */
const HOLD_MS = 380;
const HERO_WAIT_MS = 1500;
const FLY_MS = 720;
const REVEAL_MS = 320;

/** The sigil's own geometry, in its 1000-unit square (components/wallpaper/Sigil.tsx). */
const RING_R = 230;
const RING_GAP = 46;
const TICK_HALF = 15;
const INNER_R = 196;
const HALO_R = 480;

type Rgb = [number, number, number];

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const easeOut = (x: number) => 1 - (1 - x) ** 3;
const rgba = ([r, g, b]: Rgb, a: number) => `rgba(${r},${g},${b},${a.toFixed(3)})`;
const mix = (a: Rgb, b: Rgb, f: number): Rgb => [
  Math.round(a[0] + (b[0] - a[0]) * f),
  Math.round(a[1] + (b[1] - a[1]) * f),
  Math.round(a[2] + (b[2] - a[2]) * f),
];

function toRgb(hex: string): Rgb {
  const n = Number.parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const PALETTE: Record<string, Rgb> = Object.fromEntries(Object.entries(SIGIL_COLOURS).map(([code, hex]) => [code, toRgb(hex)]));
const DARK = PALETTE.f;

/** Where a digit column's strip sits for `value`: an odometer, so a place turns only as the one below it wraps. */
function columnPosition(value: number, place: number): number {
  if (place === 0) return ((value % 10) + 10) % 10;
  const unit = 10 ** place;
  const base = Math.floor(value / unit) % 10;
  return base + Math.max(0, (value % unit) - (unit - 1));
}

/**
 * Holds each whole number for most of its step and rolls to the next in the
 * rest, so a short count reads as digits clicking over instead of sitting
 * half-turned; a long count still spins.
 */
function settle(value: number): number {
  const whole = Math.floor(value);
  return whole + easeInOut(clamp01((value - whole - 0.65) / 0.35));
}

/** Every day of 1826 on the rings: which ring, at what angle. */
const TICKS: Array<{ ring: number; angle: number }> = (() => {
  const out: Array<{ ring: number; angle: number }> = [];
  YEAR_LENGTHS.forEach((len, ring) => {
    for (let i = 0; i < len; i++) out.push({ ring, angle: -Math.PI / 2 + (2 * Math.PI * (i + 0.5)) / len });
  });
  return out;
})();

/** The first day on each ring (1, 366, 732, …). */
const RING_FIRST = YEAR_LENGTHS.map((_, ring) => 1 + YEAR_LENGTHS.slice(0, ring).reduce((a, b) => a + b, 0));

export function Intro() {
  const [done, setDone] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const numberRef = useRef<HTMLDivElement>(null);
  const columnRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const stripRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const skipRef = useRef<() => void>(() => {});

  useEffect(() => {
    const root = document.documentElement;
    if (root.getAttribute("data-intro") === "done") {
      setDone(true);
      return;
    }
    try {
      sessionStorage.setItem(INTRO_FLAG, "1");
    } catch {
      // Private mode can refuse storage; the intro simply plays again next load.
    }

    const overlay = overlayRef.current;
    const canvas = canvasRef.current;
    const number = numberRef.current;
    const ctx = canvas?.getContext("2d");
    if (!overlay || !canvas || !number || !ctx) return;

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const now = clockNow();
    const target = daysLeft(now);
    const today = Math.max(1, Math.min(TOTAL_DAYS, dayIndex(now)));
    const finishAt = reduced ? 700 : FILL_START_MS + FILL_MS + HOLD_MS;

    // The day codes come with /now (the LifeGrid carries them); elsewhere past days are red.
    let codes: string | null = null;
    const codeOf = (day: number): string => {
      const c = codes && codes.length >= day ? codes[day - 1] : null;
      if (day === today) return c === "p" ? "p" : "t";
      if (c && c !== "t" && c !== "f") return c;
      return day < today ? "r" : "f";
    };

    const previousOverflow = root.style.overflow;
    root.style.overflow = "hidden";

    let cancelled = false;
    let finishing = false;
    let frame = 0;
    let clockShift = 0;
    const t0 = performance.now();

    let dpr = 1;
    let width = 0;
    let height = 0;
    let scale = 1;
    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      // The circle fills most of the narrow side; the number sits inside its dark middle.
      scale = (Math.min(width, height * 0.86) / 1000) * 1.06;
      number.style.fontSize = `${Math.round(INNER_R * scale * 0.72)}px`;
    };
    resize();
    window.addEventListener("resize", resize);

    const filled = (t: number) => (reduced ? 1 : easeInOut(clamp01((t - FILL_START_MS) / FILL_MS)));

    const setNumber = (value: number) => {
      for (let place = 0; place < COLUMNS; place++) {
        const strip = stripRefs.current[place];
        if (strip) strip.style.transform = `translateY(${-columnPosition(value, place)}em)`;

        // A leading place folds away as the count drops below it (999 has three digits).
        const column = columnRefs.current[place];
        if (column && place > 0) {
          const shown = clamp01(value - (10 ** place - 1));
          column.style.width = `${shown}ch`;
          column.style.opacity = String(shown);
        }
      }
    };

    const draw = (t: number) => {
      if (!codes) codes = document.querySelector<HTMLElement>("[data-day-codes]")?.dataset.dayCodes ?? null;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const cx = width / 2;
      const cy = height / 2;
      const s = scale;

      const formed = reduced ? 1 : easeOut(clamp01(t / FORM_MS));
      const lived = today * filled(t);

      // The halo: a faint circle, the pentagon of the five years and its star, turning slowly.
      const turn = reduced ? 0 : (t / 1000) * 0.035;
      const halo = (reduced ? 1 : clamp01(t / 900)) * 0.9;
      const vertices = Array.from({ length: 5 }, (_, i) => {
        const a = -Math.PI / 2 + (2 * Math.PI * i) / 5 + turn;
        return [cx + Math.cos(a) * HALO_R * s, cy + Math.sin(a) * HALO_R * s] as const;
      });
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba([42, 45, 50], halo);
      ctx.beginPath();
      ctx.arc(cx, cy, HALO_R * s, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = rgba([36, 39, 44], halo);
      ctx.beginPath();
      vertices.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.closePath();
      ctx.stroke();
      ctx.strokeStyle = rgba([58, 31, 34], halo * 0.8);
      ctx.beginPath();
      [0, 2, 4, 1, 3].forEach((k, i) => (i === 0 ? ctx.moveTo(vertices[k][0], vertices[k][1]) : ctx.lineTo(vertices[k][0], vertices[k][1])));
      ctx.closePath();
      ctx.stroke();

      // The rings: every day a tick. They sweep in dark, clockwise from the top, the
      // inner ring first; then the days lived fill in with their colours.
      ctx.lineCap = "butt";
      for (let ring = 0; ring < YEAR_LENGTHS.length; ring++) {
        const r = RING_R + ring * RING_GAP;
        const len = YEAR_LENGTHS[ring];
        ctx.lineWidth = ((2 * Math.PI * r) / len) * 0.62 * s;
        const sweep = reduced ? 1 : clamp01((formed * 1.35 - ring * 0.07) / 1);
        const first = RING_FIRST[ring];
        // Batch the ticks by colour: a handful of strokes per ring, not hundreds.
        const batches = new Map<string, Array<{ x1: number; y1: number; x2: number; y2: number }>>();
        for (let i = 0; i < len; i++) {
          if ((i + 0.5) / len > sweep) break;
          const day = first + i;
          const { angle } = TICKS[day - 1];
          let colour: Rgb = DARK;
          let alpha = 1;
          if (day <= Math.floor(lived)) colour = PALETTE[codeOf(day)] ?? DARK;
          else if (day === Math.floor(lived) + 1 && lived > Math.floor(lived)) colour = mix(DARK, PALETTE[codeOf(day)] ?? DARK, lived - Math.floor(lived));
          else if (codeOf(day) === "q" || codeOf(day) === "n") colour = PALETTE[codeOf(day)];
          if ((i + 0.5) / len > sweep - 0.04) alpha = clamp01((sweep - (i + 0.5) / len) / 0.04);
          const key = rgba(colour, alpha);
          const list = batches.get(key) ?? [];
          list.push({
            x1: cx + Math.cos(angle) * (r - TICK_HALF) * s,
            y1: cy + Math.sin(angle) * (r - TICK_HALF) * s,
            x2: cx + Math.cos(angle) * (r + TICK_HALF) * s,
            y2: cy + Math.sin(angle) * (r + TICK_HALF) * s,
          });
          batches.set(key, list);
        }
        for (const [style, lines] of batches) {
          ctx.strokeStyle = style;
          ctx.beginPath();
          for (const l of lines) {
            ctx.moveTo(l.x1, l.y1);
            ctx.lineTo(l.x2, l.y2);
          }
          ctx.stroke();
        }
      }

      // Today, once reached: a soft white glow that blooms and settles.
      const reached = filled(t) >= 1;
      if (reached && !reduced) {
        const since = t - (FILL_START_MS + FILL_MS);
        const glow = Math.exp(-since / 260) * clamp01(since / 60);
        const { ring, angle } = TICKS[today - 1];
        const r = (RING_R + ring * RING_GAP) * s;
        const gx = cx + Math.cos(angle) * r;
        const gy = cy + Math.sin(angle) * r;
        const radius = (18 + 30 * glow) * s;
        const gradient = ctx.createRadialGradient(gx, gy, 0, gx, gy, radius);
        gradient.addColorStop(0, rgba([242, 242, 242], 0.55 * glow + 0.15));
        gradient.addColorStop(1, rgba([242, 242, 242], 0));
        ctx.fillStyle = gradient;
        ctx.beginPath();
        ctx.arc(gx, gy, radius, 0, Math.PI * 2);
        ctx.fill();
      }

      // The dark middle the number sits in.
      ctx.fillStyle = "#0E0F11";
      ctx.strokeStyle = rgba([28, 31, 35], formed);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, INNER_R * s, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    };

    const waitForHero = () =>
      new Promise<HTMLElement | null>((resolve) => {
        // Only /now has the countdown to land on.
        if (window.location.pathname !== "/now" && window.location.pathname !== "/") {
          resolve(null);
          return;
        }
        const started = performance.now();
        const look = () => {
          if (cancelled) return resolve(null);
          const hero = document.querySelector<HTMLElement>("[data-countdown-hero]");
          if (hero && hero.getClientRects().length > 0) return resolve(hero);
          if (performance.now() - started > HERO_WAIT_MS) return resolve(null);
          requestAnimationFrame(look);
        };
        look();
      });

    const finish = async () => {
      finishing = true;
      try {
        const hero = await waitForHero();
        if (cancelled) return;

        // The circle drifts outward and fades as the number leaves it.
        canvas.animate(
          [
            { opacity: 1, transform: "scale(1)" },
            { opacity: 0, transform: "scale(1.08)" },
          ],
          { duration: reduced ? 200 : 620, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "forwards" },
        );

        const from = number.getBoundingClientRect();
        if (hero && !reduced) {
          const to = hero.getBoundingClientRect();
          await number.animate(
            [
              { transform: "translate(0px, 0px) scale(1)" },
              {
                transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) scale(${to.height / from.height})`,
              },
            ],
            { duration: FLY_MS, easing: "cubic-bezier(0.65, 0, 0.35, 1)", fill: "forwards" },
          ).finished;
        } else {
          await number.animate(
            [
              { opacity: 1, transform: "translateY(0px) scale(1)" },
              { opacity: 0, transform: `translateY(${-Math.round(from.top * 0.6)}px) scale(0.5)` },
            ],
            { duration: reduced ? 200 : 560, easing: "cubic-bezier(0.65, 0, 0.35, 1)", fill: "forwards" },
          ).finished;
        }
        if (cancelled) return;

        await overlay.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: REVEAL_MS,
          easing: "ease-out",
          fill: "forwards",
        }).finished;
      } catch {
        // An animation cancelled on the way out; there is nothing left to show.
      }
      if (cancelled) return;

      cancelled = true;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      root.style.overflow = previousOverflow;
      setDone(true);
    };

    skipRef.current = () => {
      clockShift = Math.max(clockShift, finishAt - (performance.now() - t0));
    };

    const tick = (nowMs: number) => {
      if (cancelled) return;
      const t = nowMs - t0 + clockShift;
      setNumber(settle(TOTAL_DAYS - (TOTAL_DAYS - target) * filled(t)));
      if (!finishing) draw(t);
      if (!finishing && t >= finishAt) void finish();
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      root.style.overflow = previousOverflow;
    };
  }, []);

  if (done) return null;

  return (
    <div
      ref={overlayRef}
      data-intro-overlay
      aria-hidden="true"
      onPointerDown={() => skipRef.current()}
      className="fixed inset-0 z-[120] bg-bg"
    >
      <canvas ref={canvasRef} className="absolute inset-0 block size-full" style={{ transformOrigin: "50% 50%" }} />
      <div className="absolute inset-0 flex items-center justify-center">
        <div ref={numberRef} className="num flex text-[64px] leading-none text-text" style={{ transformOrigin: "0 0" }}>
          {Array.from({ length: COLUMNS }, (_, i) => {
            const place = COLUMNS - 1 - i;
            return (
              <span
                key={place}
                ref={(el) => {
                  columnRefs.current[place] = el;
                }}
                className="relative block h-[1em] w-[1ch] overflow-hidden"
              >
                <span
                  ref={(el) => {
                    stripRefs.current[place] = el;
                  }}
                  className="absolute inset-x-0 top-0 block"
                  style={{ transform: `translateY(${-columnPosition(TOTAL_DAYS, place)}em)` }}
                >
                  {STRIP.map((digit, n) => (
                    <span key={n} className="block h-[1em] text-center">
                      {digit}
                    </span>
                  ))}
                </span>
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
