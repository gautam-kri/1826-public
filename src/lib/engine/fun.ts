/**
 * The Fun tab: one list, no "done" and "to do" headings. Main things
 * with their sub-things; finished ones on top, part-done ones next (five
 * bridges to sketch, two of them drawn), untouched ones at the bottom.
 */

export interface FunNode {
  id: string;
  parentId: string | null;
  title: string;
  doneOn: string | null;
  sort: number;
  createdAt: string | null;
}

/** 1 when done; a main thing with sub-things is as done as its sub-things. */
export function funProgress<T extends FunNode>(nodes: T[]): Map<string, number> {
  const children = new Map<string, T[]>();
  for (const n of nodes) {
    if (!n.parentId) continue;
    const list = children.get(n.parentId) ?? [];
    list.push(n);
    children.set(n.parentId, list);
  }
  const out = new Map<string, number>();
  const visit = (n: T, seen: Set<string>): number => {
    const cached = out.get(n.id);
    if (cached !== undefined) return cached;
    let p: number;
    const kids = (children.get(n.id) ?? []).filter((k) => !seen.has(k.id));
    if (n.doneOn) p = 1;
    else if (kids.length === 0) p = 0;
    else {
      const next = new Set(seen).add(n.id);
      p = kids.reduce((s, k) => s + visit(k, next), 0) / kids.length;
    }
    out.set(n.id, p);
    return p;
  };
  for (const n of nodes) visit(n, new Set());
  return out;
}

const band = (p: number) => (p >= 1 ? 0 : p > 0 ? 1 : 2);

/** Finished first (most recent first), then part-done (furthest along first), then the rest. */
export function sortFun<T extends FunNode>(items: T[], progress: Map<string, number>): T[] {
  return [...items].sort((a, b) => {
    const pa = progress.get(a.id) ?? 0;
    const pb = progress.get(b.id) ?? 0;
    const byBand = band(pa) - band(pb);
    if (byBand !== 0) return byBand;
    if (pa >= 1 && pb >= 1) return (b.doneOn ?? "").localeCompare(a.doneOn ?? "");
    if (pa !== pb) return pb - pa;
    return a.sort - b.sort || (a.createdAt ?? "").localeCompare(b.createdAt ?? "");
  });
}

/** How far the Fun tab is maxed out: the main things' average progress. */
export function funCompletion<T extends FunNode>(nodes: T[], progress: Map<string, number>): number {
  const top = nodes.filter((n) => !n.parentId);
  if (top.length === 0) return 0;
  return top.reduce((s, n) => s + (progress.get(n.id) ?? 0), 0) / top.length;
}

/** Things done, main and sub alike. */
export function funDoneCount<T extends FunNode>(nodes: T[]): number {
  return nodes.filter((n) => n.doneOn).length;
}
