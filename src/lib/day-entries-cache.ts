/**
 * Pure helpers for showing a day's order change at once, before the write finishes
 * (optimistic cache of the ["day-entries", dayId] query). No Supabase or React imports,
 * so they stay unit-testable.
 *
 * The rules are the same functions the writes use: planResortByTime (time edits, #44)
 * and renumberUpdates (drag / sort by distance), so what is shown is what gets written.
 */
import type { QueryClient } from "@tanstack/react-query";
import {
  compareDayEntryOrder,
  planResortByTime,
  renumberUpdates,
  timeToMinutes,
  type DayOrderEntry,
  type OrderUpdate,
} from "./day-insert-order";

/** Query key of a day's stops (shared with dayEntriesQuery). */
export const dayEntriesKey = (dayId: string) => ["day-entries", dayId] as const;

/** Rows in display order (display_order, then time); stable, so equal rows keep their order. */
export function inDisplayOrder<T extends DayOrderEntry>(rows: readonly T[]): T[] {
  return [...rows].sort(compareDayEntryOrder);
}

/** The rows with `updates` applied, in the new display order. Untouched rows keep their object. */
export function applyOrderUpdates<T extends DayOrderEntry>(
  rows: readonly T[],
  updates: readonly OrderUpdate[],
): T[] {
  if (updates.length === 0) return inDisplayOrder(rows);
  const next = new Map(updates.map((u) => [u.id, u.display_order]));
  return inDisplayOrder(
    rows.map((r) => (next.has(r.id) ? { ...r, display_order: next.get(r.id)! } : r)),
  );
}

export type ReorderPlan<T> = {
  /** Rows in the new order with their new display_order (for the cache). */
  rows: T[];
  /** display_order writes, only rows whose stored value differs, from the last position back. */
  updates: OrderUpdate[];
  /** Ids whose position in the list changed. */
  moved: string[];
};

/**
 * Plan for putting the day in `orderIds` order (drag, sort by distance). Ids not in the day are
 * ignored; day rows missing from `orderIds` keep their relative order after the listed ones.
 */
export function planReorder<T extends DayOrderEntry>(
  rows: readonly T[],
  orderIds: readonly string[],
): ReorderPlan<T> {
  const current = inDisplayOrder(rows);
  const byId = new Map(current.map((r) => [r.id, r]));
  const seen = new Set<string>();
  const next: T[] = [];
  for (const id of orderIds) {
    const r = byId.get(id);
    if (!r || seen.has(id)) continue;
    seen.add(id);
    next.push(r);
  }
  for (const r of current) if (!seen.has(r.id)) next.push(r);
  const updates = renumberUpdates(next).sort((a, b) => b.display_order - a.display_order);
  const moved = next.filter((r, i) => current[i]?.id !== r.id).map((r) => r.id);
  const changed = new Set(updates.map((u) => u.id));
  return {
    rows: next.map((r, i) => (changed.has(r.id) ? { ...r, display_order: i } : r)),
    updates,
    moved,
  };
}

/** One row patched (link, location, description…); same array order. */
export function withEntryPatch<T extends { id: string }>(
  rows: readonly T[],
  id: string,
  patch: Partial<T>,
): T[] {
  return rows.map((r) => (r.id === id ? { ...r, ...patch } : r));
}

/**
 * A stop's new time, as the day will look after saving it: the time is set and, when the time
 * really changed, the day is resorted with planResortByTime (the same rule resortDayByTime writes).
 */
export function withTimeEdit<T extends DayOrderEntry>(
  rows: readonly T[],
  id: string,
  time: string | null,
): T[] {
  const old = rows.find((r) => r.id === id);
  if (!old) return [...rows];
  const patched = withEntryPatch(rows, id, { time_of_day: time } as Partial<T>);
  if (timeToMinutes(old.time_of_day) === timeToMinutes(time)) return patched;
  const ordered = inDisplayOrder(patched);
  return applyOrderUpdates(ordered, planResortByTime(ordered).updates);
}

/**
 * Shows `update` in the day's cached rows at once and returns the rollback to the rows before.
 * An in-flight fetch of the day is cancelled first so it can't overwrite the new rows; when the
 * day is not cached there is nothing to show and the rollback does nothing.
 */
export function setDayEntriesOptimistic<T>(
  qc: Pick<QueryClient, "cancelQueries" | "getQueryData" | "setQueryData">,
  dayId: string,
  update: (rows: T[]) => T[],
): () => void {
  const key = dayEntriesKey(dayId);
  void qc.cancelQueries({ queryKey: key, exact: true });
  const prev = qc.getQueryData<T[]>(key);
  if (prev === undefined) return () => {};
  qc.setQueryData<T[]>(key, update(prev));
  return () => {
    qc.setQueryData<T[]>(key, prev);
  };
}
