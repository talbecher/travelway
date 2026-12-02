import {
  nightHotelFor,
  resolveDayLocation,
  stopReadLocation,
  type NightHotel,
  type SavedRecLocation,
  type StoredLocation,
} from "./day-location";
import type { LatLng } from "./coords";
import type { NavigationTarget } from "./stop-navigation";

/** Day-stop fields the read-time location reads (home summary rows carry these). */
export type ReadLocationStop = StoredLocation & {
  id: string;
  entry_type: string;
  title: string;
  location_name?: string | null;
  linked_recommendation_id?: string | null;
  linked_hotel_id?: string | null;
  /** Embedded linked recommendation (home summary select), used when the trip list lacks it. */
  recommendations?: StoredLocation | null;
};

export type WithReadLocation<T> = T & { linked_location: StoredLocation | null };

/**
 * The day screen's read-time location source for the home screen (nothing is written): each stop
 * gets `linked_location` from stopReadLocation — its linked recommendation (trip list, else the
 * embedded row), its linked hotel or the night's matching hotel (nightHotelFor on the day's date),
 * then a single saved recommendation it names.
 */
export function withReadLocations<T extends ReadLocationStop, R extends SavedRecLocation, H extends NightHotel>(
  entries: readonly T[],
  ctx: { recs: readonly R[]; hotels: readonly H[]; date: string | null | undefined },
): WithReadLocation<T>[] {
  const nightHotel = nightHotelFor(ctx.hotels, ctx.date);
  const byId = new Map(ctx.recs.map((r) => [r.id, r] as const));
  return entries.map((entry) => {
    const linkedRec = entry.linked_recommendation_id
      ? (byId.get(entry.linked_recommendation_id) ?? entry.recommendations ?? null)
      : null;
    return {
      ...entry,
      linked_location: stopReadLocation(entry, { linkedRec, hotels: ctx.hotels, nightHotel, recs: ctx.recs }),
    };
  });
}

/** Same as the day screen's coordsOf: own point, else the read-time location, else the embedded rec. */
export function stopPoint(
  entry: StoredLocation & { linked_location?: StoredLocation | null; recommendations?: StoredLocation | null },
): LatLng | null {
  return resolveDayLocation(entry, entry.linked_location ?? entry.recommendations ?? null);
}

/** Navigation target for a home stop row: the resolved point when there is one. */
export function stopNavTarget(
  entry: StoredLocation & { linked_location?: StoredLocation | null; recommendations?: StoredLocation | null },
  title: string,
): NavigationTarget {
  const point = stopPoint(entry);
  return {
    title,
    latitude: point?.lat ?? null,
    longitude: point?.lng ?? null,
    google_maps_url: entry.google_maps_url ?? null,
  };
}
