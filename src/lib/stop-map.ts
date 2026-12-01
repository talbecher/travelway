/**
 * Pure helpers for the day screen's "הצג במפה" (one stop on a map with the saved
 * recommendations around it). No Supabase or Leaflet imports, so this stays unit-testable.
 */
import { stopNearbyRecs, type NearbyRec, type NearbyRecInput } from "./day-nearby-recs";
import { timeToMinutes } from "./day-insert-order";

export type StopMapRecInput = NearbyRecInput & { status?: string | null };

export type StopMapRec<R> = NearbyRec<R> & { visited: boolean };

/**
 * Saved recommendations for the single-stop map: within the nearby radius (1.5 km, inclusive) of
 * the stop, without recommendations already linked to the day (`dayRecIds`, which should include
 * the stop's own link) and without skipped ones. Visited ones stay and are flagged. Same ordering
 * and location rules as `stopNearbyRecs` (nearest first, unlocated recommendations left out).
 */
export function stopMapRecs<R extends StopMapRecInput>(
  recs: R[],
  input: {
    stop: { id: string; title: string; lat: number; lng: number } | null;
    dayRecIds: Iterable<string>;
    maxKm?: number;
  },
): StopMapRec<R>[] {
  const eligible = recs.filter((r) => r.status !== "skipped");
  return stopNearbyRecs(eligible, {
    stop: input.stop,
    excludeRecIds: input.dayRecIds,
    maxKm: input.maxKm,
  }).map((item) => ({ ...item, visited: item.rec.status === "visited" }));
}

function hhmm(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Stop time + `plusMinutes` as "HH:MM", or null when the stop has no valid time or it passes midnight. */
export function suggestTimeAfter(stopTime: string | null | undefined, plusMinutes = 60): string | null {
  const t = timeToMinutes(stopTime);
  if (t == null) return null;
  const next = t + plusMinutes;
  return next > 23 * 60 + 59 ? null : hhmm(next);
}

/**
 * Time to store for a stop inserted right after `stopTime`.
 * - No choice (empty) → null: an untimed stop keeps its slot when the day is sorted by time.
 * - A choice is allowed only when the stop itself has a valid time and the choice is not earlier
 *   than it (an earlier time would move the new stop before the anchor on "sort by time").
 * Returns `{ ok: false }` for an invalid choice so the caller can block the add.
 */
export function insertAfterTime(
  stopTime: string | null | undefined,
  chosen: string | null | undefined,
): { ok: true; time: string | null } | { ok: false; reason: "no-stop-time" | "invalid" | "before-stop" } {
  const raw = chosen?.trim() ?? "";
  if (!raw) return { ok: true, time: null };
  const anchor = timeToMinutes(stopTime);
  if (anchor == null) return { ok: false, reason: "no-stop-time" };
  const t = timeToMinutes(raw);
  if (t == null) return { ok: false, reason: "invalid" };
  if (t < anchor) return { ok: false, reason: "before-stop" };
  return { ok: true, time: hhmm(t) };
}
