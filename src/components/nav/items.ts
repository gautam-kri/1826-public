/** Nav order is fixed by the spec: the home screen, the day's list, the goals, the fun, the game. */
export const NAV_ITEMS = [
  { href: "/now", label: "Home" },
  { href: "/today", label: "Today" },
  { href: "/goals", label: "Goals" },
  { href: "/fun", label: "Fun" },
  { href: "/rank", label: "Rank" },
  { href: "/settings", label: "Settings" },
] as const;

export type NavItem = (typeof NAV_ITEMS)[number];

/** A nav item is active for its own route and anything nested under it. */
export function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}
