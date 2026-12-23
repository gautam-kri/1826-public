import Link from "next/link";

const LINKS = [
  { href: "/settings/goals", title: "Goals", body: "Add, rename, break down, reorder or drop goals; set readings like your go rank." },
  { href: "/settings/watched", title: "Watch list", body: "Tick what you have already seen; add titles." },
  { href: "/settings/routines", title: "Routines", body: "The workout, the diet line, calls: what goes on every day's list, and when." },
  { href: "/settings/day", title: "Day, diet and timeline", body: "Wake and lights-out, the calorie line, the canteen menu, and the goals on the timeline." },
];

/** The way into editing the plan: everything the other tabs only display. */
export function PlanLinks() {
  return (
    <section className="mb-10">
      <p className="label mb-3">your plan</p>
      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {LINKS.map((l) => (
          <li key={l.href}>
            <Link href={l.href} className="block h-full rounded-box border border-border bg-surface px-4 py-3 transition-colors hover:border-text-3">
              <span className="text-body text-text">{l.title}</span>
              <span className="mt-1 block text-[13px] leading-relaxed text-text-3">{l.body}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Back to Settings from one of its pages. */
export function BackToSettings() {
  return (
    <Link href="/settings" className="mb-4 inline-block text-sec text-text-3 hover:text-text-2">
      ‹ Settings
    </Link>
  );
}
