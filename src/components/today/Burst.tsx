"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";

/**
 * The victory burst: small squares (the life grid's) flung from where the box
 * was ticked, tumbling and falling as they fade. One full-screen canvas,
 * drawn only while something is in flight. Under reduced motion, a handful of
 * squares that barely move.
 */

export interface BurstHandle {
  burst: (x: number, y: number, opts?: { colours?: string[]; count?: number; power?: number }) => void;
  /** Squares raining from the top: a cleared day. */
  rain: (colours: string[], seconds?: number) => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  spin: number;
  life: number;
  max: number;
  colour: string;
}

export const DEFAULT_COLOURS = ["#6FA88F", "#6E8DB5", "#B48AA8", "#E0C27A", "#C47FB0"];

export const Burst = forwardRef<BurstHandle>(function Burst(_props, ref) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const particles = useRef<Particle[]>([]);
  const frame = useRef(0);
  const reduced = useRef(false);

  useEffect(() => {
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const resize = () => {
      const c = canvas.current;
      if (!c) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      c.width = window.innerWidth * dpr;
      c.height = window.innerHeight * dpr;
      c.getContext("2d")?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(frame.current);
    };
  }, []);

  const run = () => {
    if (frame.current) return;
    let last = performance.now();
    const step = (now: number) => {
      const c = canvas.current;
      const g = c?.getContext("2d");
      if (!c || !g) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      g.clearRect(0, 0, window.innerWidth, window.innerHeight);
      particles.current = particles.current.filter((p) => p.life < p.max);
      for (const p of particles.current) {
        p.life += dt;
        p.vy += 900 * dt;
        p.vx *= 0.985;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.spin * dt;
        g.save();
        g.globalAlpha = Math.max(0, 1 - p.life / p.max);
        g.translate(p.x, p.y);
        g.rotate(p.rot);
        g.fillStyle = p.colour;
        g.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
        g.restore();
      }
      if (particles.current.length > 0) frame.current = requestAnimationFrame(step);
      else frame.current = 0;
    };
    frame.current = requestAnimationFrame(step);
  };

  useImperativeHandle(ref, () => ({
    burst(x, y, opts = {}) {
      const colours = opts.colours ?? DEFAULT_COLOURS;
      const count = reduced.current ? 6 : (opts.count ?? 28);
      const power = reduced.current ? 60 : (opts.power ?? 420);
      for (let i = 0; i < count; i++) {
        const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.4;
        const speed = power * (0.45 + Math.random() * 0.75);
        particles.current.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 3 + Math.random() * 5,
          rot: Math.random() * Math.PI,
          spin: (Math.random() - 0.5) * 14,
          life: 0,
          max: 0.7 + Math.random() * 0.6,
          colour: colours[i % colours.length],
        });
      }
      run();
    },
    rain(colours, seconds = 2.4) {
      const count = reduced.current ? 12 : 140;
      for (let i = 0; i < count; i++) {
        particles.current.push({
          x: Math.random() * window.innerWidth,
          y: -20 - Math.random() * window.innerHeight * 0.6,
          vx: (Math.random() - 0.5) * 80,
          vy: 60 + Math.random() * 200,
          size: 4 + Math.random() * 6,
          rot: Math.random() * Math.PI,
          spin: (Math.random() - 0.5) * 8,
          life: 0,
          max: seconds * (0.7 + Math.random() * 0.5),
          colour: colours[i % colours.length],
        });
      }
      run();
    },
  }));

  return <canvas ref={canvas} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[60] h-full w-full" />;
});
