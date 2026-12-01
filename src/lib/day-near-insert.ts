/**
 * Pure rule for "add to day" without a time: insert the recommendation right after the day's
 * stop that is geographically nearest to it, when both have a point and the distance is within
 * NEAR_STOP_INSERT_KM; otherwise the caller appends at the end (existing behavior).
 * No Supabase imports, so this stays unit-testable.
 */
import type { LatLng } from "./coords";
import { locationDistanceKm } from "./day-location";

export const NEAR_STOP_INSERT_KM = 3;

export type NearInsertStop = {
  id: string;
  title: string;
  /** Read-time point of the stop (own, linked, hotel or saved-rec match), or null. */
  point: LatLng | null;
  linked_recommendation_id?: string | null;
};

export type NearInsertAnchor = { id: string; title: string; km: number };

/**
 * Nearest located stop to `recPoint` within `maxKm` (inclusive). Stops already linked to the same
 * recommendation are ignored (a re-add never anchors on its own copy). Ties keep the earlier stop
 * in day order. Null without a rec point, without located stops, or when all are farther.
 */
export function nearestStopForInsert(
  stops: readonly NearInsertStop[],
  recPoint: LatLng | null,
  opts: { recId?: string | null; maxKm?: number } = {},
): NearInsertAnchor | null {
  if (!recPoint) return null;
  const maxKm = opts.maxKm ?? NEAR_STOP_INSERT_KM;
  let best: NearInsertAnchor | null = null;
  for (const s of stops) {
    if (!s.point) continue;
    if (opts.recId && s.linked_recommendation_id === opts.recId) continue;
    const km = locationDistanceKm(
      { latitude: s.point.lat, longitude: s.point.lng },
      { latitude: recPoint.lat, longitude: recPoint.lng },
    );
    if (km == null || km > maxKm) continue;
    if (!best || km < best.km) best = { id: s.id, title: s.title, km };
  }
  return best;
}
