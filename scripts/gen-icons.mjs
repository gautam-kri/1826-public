#!/usr/bin/env node
/**
 * Generates the web app's icons from the mark in scripts/mark.mjs: a rosette of
 * ten circles in the day colours round a white diamond, inside a thin ring.
 *
 *   npm run gen:icons
 *
 * Writes to public/icons/ (new names for a new picture: phones cache an
 * installed app's icon by its address):
 *   rosette-192.png, rosette-512.png            purpose "any": a dark disc, transparent
 *                                               outside it, which a round launcher mask
 *                                               fills instead of shrinking a square onto
 *                                               a white plate.
 *   rosette-maskable-192.png, rosette-maskable-512.png
 *                                               purpose "maskable": the background edge to
 *                                               edge, the mark inside the central 80% circle.
 *   rosette-apple-180.png                       iOS: square and opaque.
 *   rosette-badge-96.png                        the status-bar badge for notifications: the
 *                                               mark in white, bolder, on transparency.
 *   rosette.svg                                 the round geometry.
 *
 * No dependencies: the mark is circles and a square, drawn 4x oversampled, and
 * PNG is zlib plus four CRC'd chunks.
 */
import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { BG, CENTRE, HEART, PETAL, PETALS, REACH, RING, UNIT } from "./mark.mjs";

const OUT_DIR = path.join(process.cwd(), "public", "icons");

const rgbOf = (hex) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/**
 * The shapes to paint, in order, in mark units. `mono` is the badge: white,
 * every other circle, strokes thick enough to survive 24 pixels.
 */
function shapes(mono) {
  if (mono) {
    return [
      { kind: "ring", cx: CENTRE, cy: CENTRE, r: RING.r, width: 22, colour: [255, 255, 255], alpha: 1 },
      ...PETALS.filter((_, k) => k % 2 === 0).map((p) => ({ kind: "ring", cx: p.cx, cy: p.cy, r: p.r, width: 22, colour: [255, 255, 255], alpha: 1 })),
      { kind: "diamond", cx: CENTRE, cy: CENTRE, half: HEART.half * 1.8, colour: [255, 255, 255], alpha: 1 },
    ];
  }
  return [
    { kind: "ring", cx: CENTRE, cy: CENTRE, r: RING.r, width: RING.width, colour: rgbOf(RING.colour), alpha: 1 },
    ...PETALS.map((p) => ({ kind: "ring", cx: p.cx, cy: p.cy, r: p.r, width: PETAL.width, colour: rgbOf(p.colour), alpha: PETAL.alpha })),
    { kind: "diamond", cx: CENTRE, cy: CENTRE, half: HEART.half, colour: rgbOf(HEART.colour), alpha: 1 },
  ];
}

function covers(s, x, y) {
  if (s.kind === "ring") return Math.abs(Math.hypot(x - s.cx, y - s.cy) - s.r) <= s.width / 2;
  return Math.abs(x - s.cx) + Math.abs(y - s.cy) <= s.half;
}

/**
 * Paints a tile of `size` pixels, 4x oversampled. `scale` is pixels per mark
 * unit, centred. `ground` is "disc" (dark disc, transparent outside), "square"
 * (dark to the edges) or "none" (transparent: the badge).
 */
function rasterise(size, scale, ground, mono) {
  const SS = 4;
  const list = shapes(mono);
  const bg = rgbOf(BG);
  const out = Buffer.alloc(size * size * 4);
  const half = size / 2;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const fx = px + (sx + 0.5) / SS;
          const fy = py + (sy + 0.5) / SS;
          // Mark units, centred on the tile.
          const x = CENTRE + (fx - half) / scale;
          const y = CENTRE + (fy - half) / scale;

          let cr = 0;
          let cg = 0;
          let cb = 0;
          let ca = 0;
          if (ground === "square" || (ground === "disc" && Math.hypot(fx - half, fy - half) <= half)) {
            [cr, cg, cb] = bg;
            ca = 1;
          }
          for (const s of list) {
            if (!covers(s, x, y)) continue;
            // Source over.
            const oa = s.alpha + ca * (1 - s.alpha);
            if (oa > 0) {
              cr = (s.colour[0] * s.alpha + cr * ca * (1 - s.alpha)) / oa;
              cg = (s.colour[1] * s.alpha + cg * ca * (1 - s.alpha)) / oa;
              cb = (s.colour[2] * s.alpha + cb * ca * (1 - s.alpha)) / oa;
            }
            ca = oa;
          }
          r += cr * ca;
          g += cg * ca;
          b += cb * ca;
          a += ca;
        }
      }
      const o = (py * size + px) * 4;
      const n = SS * SS;
      out[o] = a > 0 ? Math.round(r / a) : 0;
      out[o + 1] = a > 0 ? Math.round(g / a) : 0;
      out[o + 2] = a > 0 ? Math.round(b / a) : 0;
      out[o + 3] = Math.round((a / n) * 255);
    }
  }
  return out;
}

// --------------------------------------------------------------------------
// PNG
// --------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

function encodePng(size, rgba) {
  const stride = size * 4;
  const raw = Buffer.alloc((stride + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// --------------------------------------------------------------------------
// SVG
// --------------------------------------------------------------------------

const r2 = (n) => Math.round(n * 100) / 100;

function buildSvg() {
  const petals = PETALS.map(
    (p) => `  <circle cx="${r2(p.cx)}" cy="${r2(p.cy)}" r="${p.r}" fill="none" stroke="${p.colour}" stroke-opacity="${PETAL.alpha}" stroke-width="${PETAL.width}" />`,
  ).join("\n");
  const h = HEART.half;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${UNIT} ${UNIT}" width="${UNIT}" height="${UNIT}">
  <circle cx="${CENTRE}" cy="${CENTRE}" r="${CENTRE}" fill="${BG}" />
  <circle cx="${CENTRE}" cy="${CENTRE}" r="${RING.r}" fill="none" stroke="${RING.colour}" stroke-width="${RING.width}" />
${petals}
  <polygon points="${CENTRE},${CENTRE - h} ${CENTRE + h},${CENTRE} ${CENTRE},${CENTRE + h} ${CENTRE - h},${CENTRE}" fill="${HEART.colour}" />
</svg>
`;
}

// --------------------------------------------------------------------------

mkdirSync(OUT_DIR, { recursive: true });
const write = (name, size, scale, ground, mono = false) => {
  writeFileSync(path.join(OUT_DIR, name), encodePng(size, rasterise(size, scale, ground, mono)));
  console.log(`wrote ${name}`);
};

for (const size of [192, 512]) {
  // The disc is the whole tile.
  write(`rosette-${size}.png`, size, size / UNIT, "disc");
  // Everything inside the central 80% circle.
  write(`rosette-maskable-${size}.png`, size, (0.4 * size) / REACH, "square");
}
write("rosette-apple-180.png", 180, 180 / UNIT, "square");
write("rosette-badge-96.png", 96, (0.48 * 96) / (RING.r + 11), "none", true);
writeFileSync(path.join(OUT_DIR, "rosette.svg"), buildSvg());
console.log("wrote rosette.svg");
