/** Each skill's colour (the CSS variables in globals.css), for chips, strips and the Rank tab. */
export const SKILL_COLOUR: Record<string, string> = {
  desk: "var(--sk-desk)",
  body: "var(--sk-body)",
  mind: "var(--sk-mind)",
  presence: "var(--sk-presence)",
  wander: "var(--sk-wander)",
  kin: "var(--sk-kin)",
  vault: "var(--sk-vault)",
};

/** The same colours as hex, for screens outside the page (the wallpapers). */
export const SKILL_HEX: Record<string, string> = {
  desk: "#6E8DB5",
  body: "#6FA88F",
  mind: "#B48AA8",
  presence: "#C9A25E",
  wander: "#D58C6E",
  kin: "#8F7BC8",
  vault: "#7B8390",
};

export function skillColour(skill: string | null | undefined): string {
  return (skill && SKILL_COLOUR[skill]) || "var(--text-2)";
}
