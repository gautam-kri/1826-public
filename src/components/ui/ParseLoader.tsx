"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/cn";

const PALETTE_VARS = ["--c-productive", "--c-routine", "--c-sleep", "--c-unproductive", "--c-leisure"];
const PALETTE_FALLBACK = ["#6FA88F", "#7B8390", "#5F6C8F", "#A86F6F", "#B48AA8"];

type Rgb = [number, number, number];

function toRgb(hex: string): Rgb {
  const h = hex.trim().replace("#", "");
  const full = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * What the owner watches while Gemini works: a round field of the life grid's
 * small squares. Rings pulse outward from the centre, each square swelling and
 * turning a quarter as a crest passes; the whole field rotates slowly and its
 * rings breathe between circles and squares, while the five activity colours
 * flow outward with them. Drawn on a canvas, one frame per display refresh,
 * and slowed right down for anyone who prefers reduced motion.
 */
export function ParseLoader({ label, className }: { label: string; className?: string }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [seconds, setSeconds] = useState(0);

  // Close the phone's keyboard and bring the animation to the middle of the
  // screen. The keyboard takes a moment to fold away and the viewport grows as
  // it does, so it is centred again as that happens, for a short while only —
  // after that, the owner's own scrolling wins.
  useEffect(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement) active.blur();

    const behavior: ScrollBehavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    const centre = () => rootRef.current?.scrollIntoView({ block: "center", behavior });

    const first = requestAnimationFrame(centre);
    let settle = 0;
    const onResize = () => {
      window.clearTimeout(settle);
      settle = window.setTimeout(centre, 80);
    };
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", onResize);
    const late = window.setTimeout(centre, 450);
    const stop = window.setTimeout(() => viewport?.removeEventListener("resize", onResize), 1500);

    return () => {
      cancelAnimationFrame(first);
      window.clearTimeout(settle);
      window.clearTimeout(late);
      window.clearTimeout(stop);
      viewport?.removeEventListener("resize", onResize);
    };
  }, []);

  useEffect(() => {
    const startedAt = performance.now();
    const id = window.setInterval(() => setSeconds((performance.now() - startedAt) / 1000), 100);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const styles = getComputedStyle(document.documentElement);
    const colours = PALETTE_VARS.map((name, i) => toRgb(styles.getPropertyValue(name) || PALETTE_FALLBACK[i]));
    const pace = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0.15 : 1;

    let side = 0;
    let dpr = 1;

    const resize = () => {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      side = canvas.clientWidth;
      canvas.width = Math.round(side * dpr);
      canvas.height = Math.round(side * dpr);
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);

    const origin = performance.now();
    let frame = 0;

    const draw = (now: number) => {
      const t = ((now - origin) / 1000) * pace;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const cells = side < 260 ? 13 : 15;
      const pitch = side / cells;
      const half = cells / 2;

      const spin = t * 0.35;
      const spinCos = Math.cos(spin);
      const spinSin = Math.sin(spin);
      // 0 draws the rings as circles, 1 as squares; it breathes between them.
      const squareness = 0.5 + 0.5 * Math.sin(t * 0.6);

      for (let row = 0; row < cells; row++) {
        for (let col = 0; col < cells; col++) {
          const ux = col + 0.5 - half;
          const uy = row + 0.5 - half;

          // The round field fades out towards its rim.
          const rim = Math.min(1, Math.max(0, (half + 0.3 - Math.hypot(ux, uy)) / 1.6));
          if (rim <= 0) continue;

          const rx = ux * spinCos - uy * spinSin;
          const ry = ux * spinSin + uy * spinCos;
          const distance =
            Math.hypot(rx, ry) * (1 - squareness) + Math.max(Math.abs(rx), Math.abs(ry)) * squareness;

          // Crests travel outward.
          const wave = 0.5 + 0.5 * Math.sin(distance * 1.05 - t * 3);
          const eased = wave * wave * (3 - 2 * wave);

          const size = pitch * (0.1 + 0.72 * eased);
          const turn = (eased * Math.PI) / 2 + spin;

          let hue = (distance * 0.07 - t * 0.1) % 1;
          if (hue < 0) hue += 1;
          const position = hue * colours.length;
          const i = Math.floor(position) % colours.length;
          const f = position - Math.floor(position);
          const [r1, g1, b1] = colours[i];
          const [r2, g2, b2] = colours[(i + 1) % colours.length];

          ctx.fillStyle = `rgba(${Math.round(r1 + (r2 - r1) * f)},${Math.round(g1 + (g2 - g1) * f)},${Math.round(
            b1 + (b2 - b1) * f,
          )},${((0.12 + 0.88 * eased) * rim).toFixed(3)})`;

          const cos = Math.cos(turn) * dpr;
          const sin = Math.sin(turn) * dpr;
          ctx.setTransform(cos, sin, -sin, cos, (col + 0.5) * pitch * dpr, (row + 0.5) * pitch * dpr);
          ctx.fillRect(-size / 2, -size / 2, size, size);
        }
      }

      frame = requestAnimationFrame(draw);
    };

    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return (
    <div
      ref={rootRef}
      role="status"
      aria-live="polite"
      className={cn("flex animate-fade-in flex-col items-center py-2", className)}
    >
      <canvas ref={canvasRef} aria-hidden="true" className="block size-[240px] nav:size-[280px]" />
      <p className="mt-3 text-sec text-text-3">
        {label}
        <span className="num"> · {seconds.toFixed(1)}s</span>
      </p>
    </div>
  );
}
