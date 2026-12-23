"use client";

import { useEffect, useRef } from "react";

export type OrbState = "idle" | "listening" | "thinking" | "speaking";

const FALLBACK: Record<string, string> = {
  "--c-goal": "#6E8DB5",
  "--c-productive": "#6FA88F",
  "--c-leisure": "#B48AA8",
  "--c-sleep": "#5F6C8F",
  "--text-2": "#8A8F98",
};

function colour(name: string): string {
  if (typeof window === "undefined") return FALLBACK[name];
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || FALLBACK[name];
}

/**
 * Butler, drawn: two rings of the life grid's small squares around a square
 * heart. At rest they breathe and turn slowly; listening, they gather in, in
 * green; thinking, a crest runs round them; speaking, they swell with his
 * voice. Canvas, one frame per display refresh, and very slow for anyone who
 * prefers reduced motion.
 */
export function Orb({
  state,
  level,
  size = 120,
  className,
}: {
  state: OrbState;
  /** 0..1, how loud the voice is right now. */
  level?: () => number;
  size?: number;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stateRef = useRef(state);
  const levelRef = useRef(level);
  useEffect(() => {
    stateRef.current = state;
    levelRef.current = level;
  }, [state, level]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    ctx.scale(dpr, dpr);

    const slow = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0.15 : 1;
    const palette = {
      idle: colour("--c-goal"),
      listening: colour("--c-productive"),
      thinking: colour("--c-leisure"),
      speaking: colour("--c-goal"),
      core: colour("--text-2"),
    };

    let raf = 0;
    let smoothed = 0;
    const start = performance.now();

    const rings = [
      { count: 12, radius: 0.24 },
      { count: 20, radius: 0.38 },
    ];

    const draw = (nowMs: number) => {
      const t = ((nowMs - start) / 1000) * slow;
      const s = stateRef.current;
      const raw = s === "speaking" ? (levelRef.current?.() ?? 0.4) : 0;
      smoothed += (raw - smoothed) * 0.25;

      ctx.clearRect(0, 0, size, size);
      const c = size / 2;
      const base = s === "listening" ? 0.85 : 1;
      const breathe = 1 + 0.04 * Math.sin(t * 1.4);

      rings.forEach((ring, r) => {
        for (let i = 0; i < ring.count; i++) {
          const a = (i / ring.count) * Math.PI * 2 + t * (r === 0 ? 0.25 : -0.18);
          let swell = 0;
          if (s === "thinking") swell = Math.max(0, Math.sin(a * 2 - t * 4)) * 0.6;
          if (s === "speaking") swell = smoothed * (0.6 + 0.4 * Math.sin(i * 1.7 + t * 9));
          if (s === "listening") swell = 0.25 + 0.2 * Math.sin(t * 5 + i);
          const radius = ring.radius * size * base * breathe * (1 + swell * 0.18);
          const x = c + Math.cos(a) * radius;
          const y = c + Math.sin(a) * radius;
          const side = size * (r === 0 ? 0.05 : 0.04) * (1 + swell * 0.9);
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(a + swell * Math.PI * 0.25);
          ctx.globalAlpha = 0.6 + 0.4 * Math.min(1, 0.4 + swell);
          ctx.fillStyle = s === "idle" && (i + r) % 5 === 0 ? palette.thinking : palette[s];
          ctx.fillRect(-side / 2, -side / 2, side, side);
          ctx.restore();
        }
      });

      const core = size * 0.11 * (1 + (s === "speaking" ? smoothed * 0.5 : 0.05 * Math.sin(t * 1.4)));
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = s === "idle" ? palette.core : palette[s];
      ctx.save();
      ctx.translate(c, c);
      ctx.rotate(Math.PI / 4 + t * 0.1);
      ctx.fillRect(-core / 2, -core / 2, core, core);
      ctx.restore();
      ctx.globalAlpha = 1;

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [size]);

  return <canvas ref={canvasRef} style={{ width: size, height: size }} className={className} aria-hidden="true" />;
}
