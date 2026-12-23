/**
 * The calorie line, adjusted: going over on a day is paid back over the
 * next three, a little each day, never below a safe floor. Going under earns
 * nothing back.
 */

/** Never plan a day below this, whatever the overshoot. */
export const KCAL_FLOOR = 1500;

export function adjustedKcal(base: number, recent: Array<number | null>): { target: number; carry: number } {
  // `recent` is the last three days, most recent first; null where nothing was entered.
  const carry = recent.slice(0, 3).reduce<number>((sum, kcal) => sum + (kcal !== null && kcal > base ? (kcal - base) / 3 : 0), 0);
  const floor = Math.max(KCAL_FLOOR, base - 400);
  const target = Math.max(floor, Math.round((base - carry) / 10) * 10);
  return { target, carry: Math.round(carry) };
}
