import type { OrderUpdate } from "./day-insert-order";

// Untyped on purpose: the caller passes the Supabase client; the tests pass a fake.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = { from: (table: string) => any };

/**
 * The single display_order write path for a day (resort by time, drag, sort by distance, the
 * shift before an insert): only the given rows (callers pass only rows that moved), one at a
 * time from the last position back, stopping at the first error (Supabase returns {error}, it
 * does not throw). If a write fails midway the rows already written keep a gap, never a tie.
 */
export async function writeDisplayOrders(
  updates: readonly OrderUpdate[],
  client: Client,
): Promise<void> {
  for (const u of [...updates].sort((a, b) => b.display_order - a.display_order)) {
    const { error } = await client
      .from("day_entries")
      .update({ display_order: u.display_order })
      .eq("id", u.id);
    if (error) throw error;
  }
}
