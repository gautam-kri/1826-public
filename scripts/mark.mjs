/**
 * The 1826 mark: a rosette. Ten circles, each passing through the centre,
 * turned 36 degrees apart, in the five colours a day can be (green, blue, pink,
 * red, and silver for the days to come), round a white diamond for today,
 * inside a thin ring. Symmetrical and round, nothing to read.
 *
 * One definition, on a 512-unit square with its centre at (256, 256), for the
 * web icons (gen-icons.mjs).
 */

export const UNIT = 512;
export const CENTRE = UNIT / 2;
export const BG = "#0E0F11";

/** The day colours, in the order they go round. */
export const PALETTE = ["#5FB47F", "#5B85C4", "#C47FB0", "#C96A68", "#D9DCE2"];

export const PETAL = { r: 104, width: 5.5, alpha: 0.85 };

/** The ten circles, in paint order, starting at the top and going clockwise. */
export const PETALS = Array.from({ length: 10 }, (_, k) => {
  const a = ((-90 + 36 * k) * Math.PI) / 180;
  return {
    cx: CENTRE + PETAL.r * Math.cos(a),
    cy: CENTRE + PETAL.r * Math.sin(a),
    r: PETAL.r,
    colour: PALETTE[k % PALETTE.length],
  };
});

export const RING = { r: 224, width: 4, colour: "#565B63" };

/** Today: a square stood on its corner, `half` from its centre to each corner. */
export const HEART = { half: 16, colour: "#F2F2F2" };

/** The furthest anything reaches from the centre (the ring and half its stroke). */
export const REACH = RING.r + RING.width / 2;
