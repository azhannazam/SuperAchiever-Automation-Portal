// Supabase/PostgREST returns at most 1000 rows per request. Use this to fetch
// every row of a query in pages, with a stable order so pages don't overlap.
import type { PostgrestError } from "@supabase/supabase-js";

type RangeQuery<T> = {
  range: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: PostgrestError | null }>;
};

/**
 * @param build  builds a fresh query each call, ALREADY ordered by a unique column
 *               (e.g. `() => supabase.from("cases").select("*").order("id")`).
 */
export async function fetchAll<T>(build: () => RangeQuery<T>, pageSize = 1000, maxRows = 200_000): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    const { data, error } = await build().range(from, from + pageSize - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    rows.push(...data);
    if (data.length < pageSize) break;
  }
  return rows;
}
