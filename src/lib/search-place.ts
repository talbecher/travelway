import { resolveDayLocation, type StoredLocation } from "./day-location";
import { fmtDistance } from "./geo";
import { stopMapRecs, type StopMapRec, type StopMapRecInput } from "./stop-map";

/** A place opened on the map from the app search: a saved recommendation, a day stop or a Google result. */
export type SearchPlace = {
  /** Unique per place; for a saved recommendation, `recId` is set too. */
  id: string;
  title: string;
  /** Entry type, for the pin color ("food", "attraction", "hotel_checkin", …). */
  type: string;
  subtitle: string | null;
  lat: number;
  lng: number;
  google_maps_url: string | null;
  recId: string | null;
};

/** The place's point (own coordinates, own Maps link, linked recommendation), or null: no "מפה" button. */
export function searchPlace(
  item: Omit<SearchPlace, "lat" | "lng" | "google_maps_url"> & StoredLocation,
  linked?: StoredLocation | null,
): SearchPlace | null {
  const point = resolveDayLocation(item, linked);
  if (!point) return null;
  const { id, title, type, subtitle, recId } = item;
  return { id, title, type, subtitle, recId, lat: point.lat, lng: point.lng, google_maps_url: item.google_maps_url ?? null };
}

/**
 * Saved recommendations around the place (same rules as the stop map, without the place itself),
 * and, when there are none, the closest one with its distance.
 */
export function recsAroundPlace<R extends StopMapRecInput & { name: string }>(
  recs: R[],
  place: SearchPlace,
  maxKm: number,
): { items: StopMapRec<R>[]; nearest: { rec: R; label: string } | null } {
  const around = (km: number) =>
    stopMapRecs(recs, { stop: place, dayRecIds: place.recId ? [place.recId] : [], maxKm: km });
  const items = around(maxKm);
  if (items.length > 0) return { items, nearest: null };
  const best = around(Infinity)[0];
  return { items, nearest: best ? { rec: best.rec, label: fmtDistance(best.km) } : null };
}
