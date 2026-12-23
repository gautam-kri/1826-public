/** Supabase answers with at most this many rows, however many match. */
const PAGE = 1000;

/**
 * Every row a query matches, a page at a time. `page` builds the query afresh
 * for each range, since a query can be sent only once. Stops at `max` rows.
 */
export async function allRows<T>(
  page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>,
  max = 20 * PAGE,
): Promise<{ rows: T[]; failed: boolean }> {
  const rows: T[] = [];
  for (let from = 0; from < max; from += PAGE) {
    const { data, error } = await page(from, from + PAGE - 1);
    if (error) return { rows, failed: true };
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return { rows, failed: false };
}
