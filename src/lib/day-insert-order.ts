/**
 * Pure helpers for where a new day stop goes and for the "sort by time" action.
 * No Supabase imports, so this stays unit-testable.
 *
 * Rule: every stop with a valid time is ordered by that time, whatever its type
 * (hotel/lodging and booked stops included). Only stops without a valid time are
 * position-fixed: they keep their slot and never act as time anchors.
 *
 * There is no lodging exception: a morning check-out or an evening "back to the
 * hotel" carries its own time and lands where that time says. A hotel stop without
 * a time stays where it is. (The AI-replace protection rule for hotel/booked rows
 * in `_day_replace_rows` is about not deleting them, not about ordering.)
 */

export type DayOrderEntry = {
  id: string;
  entry_type: string;
  time_of_day: string | null;
  display_order?: number | null;
};

/** "H:MM", "HH:MM" or "HH:MM:SS" → minutes since midnight; anything else → null. */
export function timeToMinutes(t: string | null | undefined): number | null {
  if (!t) return null;
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(t.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/** Minutes of an entry that takes part in time ordering (any type), else null. */
function anchorMinutes(e: DayOrderEntry): number | null {
  return timeToMinutes(e.time_of_day);
}

/**
 * Index in `existing` (already in display order) at which a new stop with `newTime`
 * should be inserted.
 * - No/invalid time → end of the day (unchanged behavior).
 * - Otherwise right after the last anchor whose time ≤ newTime (ties go after),
 *   so a manually unsorted list is never reordered; if every anchor is later, right
 *   before the first anchor; with no anchors at all → end.
 */
export function insertIndexByTime(
  existing: readonly DayOrderEntry[],
  newTime: string | null | undefined,
): number {
  const t = timeToMinutes(newTime);
  if (t == null) return existing.length;
  let lastLE = -1;
  let firstAnchor = -1;
  existing.forEach((e, i) => {
    const m = anchorMinutes(e);
    if (m == null) return;
    if (firstAnchor < 0) firstAnchor = i;
    if (m <= t) lastLE = i;
  });
  if (lastLE >= 0) return lastLE + 1;
  if (firstAnchor >= 0) return firstAnchor;
  return existing.length;
}

/** Display comparator shared with the day screen: display_order, then time as tie-break. */
export function compareDayEntryOrder(
  a: Pick<DayOrderEntry, "display_order" | "time_of_day">,
  b: Pick<DayOrderEntry, "display_order" | "time_of_day">,
): number {
  const oa = a.display_order ?? 0;
  const ob = b.display_order ?? 0;
  if (oa !== ob) return oa - ob;
  const ta = a.time_of_day ?? "";
  const tb = b.time_of_day ?? "";
  if (ta && tb) return ta.localeCompare(tb);
  if (ta && !tb) return -1;
  if (!ta && tb) return 1;
  return 0;
}

export type OrderUpdate = { id: string; display_order: number };

/** Positions 0..n-1 for `ordered`; only rows whose display_order actually changes. */
export function renumberUpdates(ordered: readonly DayOrderEntry[]): OrderUpdate[] {
  const out: OrderUpdate[] = [];
  ordered.forEach((e, i) => {
    if ((e.display_order ?? null) !== i) out.push({ id: e.id, display_order: i });
  });
  return out;
}

export type InsertPlan = { display_order: number; updates: OrderUpdate[] };

/**
 * Plan for inserting one new stop into `existing` (display order). Existing rows keep
 * their relative order; only rows at/after the insertion point (or rows whose stored
 * order was not contiguous) get a new display_order. Same rule for every type: a timed
 * stop (hotel included) goes by its time, an untimed one is appended.
 */
export function planDayInsert(
  existing: readonly DayOrderEntry[],
  newEntry: { time_of_day?: string | null },
): InsertPlan {
  const idx = insertIndexByTime(existing, newEntry.time_of_day ?? null);
  const updates: OrderUpdate[] = [];
  existing.forEach((e, i) => {
    const want = i < idx ? i : i + 1;
    if ((e.display_order ?? null) !== want) updates.push({ id: e.id, display_order: want });
  });
  return { display_order: idx, updates };
}

/**
 * "Sort by time": every timed stop (any type, lodging and booked included) is sorted by
 * time (stable on ties) inside the slots the timed stops already occupy; untimed stops
 * stay at their exact positions. Returns the same array exactly when the sorted order
 * equals the current order, so callers may treat identity as "already sorted".
 */
export function sortByTimeKeepingFixed<T extends DayOrderEntry>(
  entries: readonly T[],
): readonly T[] {
  const slots: number[] = [];
  const movable: { e: T; m: number; i: number }[] = [];
  entries.forEach((e, i) => {
    const m = anchorMinutes(e);
    if (m == null) return;
    slots.push(i);
    movable.push({ e, m, i });
  });
  const sorted = [...movable].sort((a, b) => a.m - b.m || a.i - b.i);
  if (sorted.every((s, k) => s === movable[k])) return entries;
  const out = [...entries];
  slots.forEach((slot, k) => {
    out[slot] = sorted[k].e;
  });
  return out;
}

/**
 * Plan for inserting one new stop **immediately after** the stop `afterId` in `existing`
 * (display order). The anchor and everything before it keep their positions; rows after it
 * shift down by one. Only rows whose display_order actually changes are returned (rows with a
 * non-contiguous stored order are normalized to their position). The new stop's time does not
 * affect placement here — the caller chose the slot. Returns null when `afterId` is not in the day.
 */
export function planDayInsertAfter(
  existing: readonly DayOrderEntry[],
  afterId: string,
): InsertPlan | null {
  const at = existing.findIndex((e) => e.id === afterId);
  if (at < 0) return null;
  const idx = at + 1;
  const updates: OrderUpdate[] = [];
  existing.forEach((e, i) => {
    const want = i < idx ? i : i + 1;
    if ((e.display_order ?? null) !== want) updates.push({ id: e.id, display_order: want });
  });
  return { display_order: idx, updates };
}

export type ResortPlan = {
  /** Ids in the new order (equal to the current order when nothing moves). */
  order: string[];
  /** display_order writes, from the last position to the first; empty when already sorted. */
  updates: OrderUpdate[];
  /** Ids whose position in the list changed. */
  moved: string[];
};

/**
 * Plan for "resort the day by time" (sortByTimeKeepingFixed). `entries` must be in display
 * order. When the order is already right there are no writes at all (gaps or ties in the stored
 * display_order are left as they are). Otherwise every row whose stored display_order differs
 * from its new position is renumbered; writes go from the end backwards.
 */
export function planResortByTime(entries: readonly DayOrderEntry[]): ResortPlan {
  const sorted = sortByTimeKeepingFixed(entries);
  const order = sorted.map((e) => e.id);
  if (sorted === entries) return { order, updates: [], moved: [] };
  const moved = sorted.filter((e, i) => entries[i]?.id !== e.id).map((e) => e.id);
  const updates = renumberUpdates(sorted).sort((a, b) => b.display_order - a.display_order);
  return { order, updates, moved };
}
