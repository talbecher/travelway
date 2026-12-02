import { resolveDayLocation, stopSavedRecLocation, type SavedRecLocation, type StoredLocation } from "./day-location";
import { haversine } from "./geo";

/** Stop types that get "היינו כאן" in the day stop sheet. Transport, flight, hotel and note never. */
const VISIT_TYPES = new Set(["attraction", "food", "shopping"]);

export function stopVisitEligible(entryType: string | null | undefined): boolean {
  return !!entryType && VISIT_TYPES.has(entryType);
}

export type VisitRecStatus = "wishlist" | "visited" | "skipped";

export type VisitStop = StoredLocation & {
  entry_type: string;
  title: string;
  location_name?: string | null;
  photo_url?: string | null;
  linked_recommendation_id?: string | null;
  linked_hotel_id?: string | null;
};

/** Fields for a new recommendation made from a stop (the rec table's own columns only). */
export type NewRecFromStop = {
  name: string;
  type: "food" | "attraction";
  address: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  google_maps_url: string | null;
  photo_url: string | null;
};

/**
 * Which of the three "היינו כאן" paths a stop takes:
 *  - linked: the stop has linked_recommendation_id (the loaded linked row).
 *  - matched: no link, but stopSavedRecLocation names exactly one saved recommendation.
 *  - create: no link and no match → a new recommendation built from the stop.
 *  - none: not eligible, or the data it needs is still loading (no button, so nothing is
 *    created while the saved list is unknown).
 * `visited` is true when the linked/matched recommendation is already visited.
 */
export type StopVisitPlan<R> =
  | { kind: "none" }
  | { kind: "linked"; rec: R; visited: boolean }
  | { kind: "matched"; rec: R; visited: boolean }
  | { kind: "create"; draft: NewRecFromStop; visited: false };

export function stopVisitPlan<R extends SavedRecLocation & { status: VisitRecStatus | string }>(
  stop: VisitStop,
  ctx: { linkedRec: R | null | undefined; recs: readonly R[]; recsLoaded: boolean; city?: string | null },
): StopVisitPlan<R> {
  if (!stopVisitEligible(stop.entry_type)) return { kind: "none" };
  if (stop.linked_recommendation_id) {
    const rec = ctx.linkedRec;
    if (!rec || rec.id !== stop.linked_recommendation_id) return { kind: "none" };
    return { kind: "linked", rec, visited: rec.status === "visited" };
  }
  if (!ctx.recsLoaded) return { kind: "none" };
  const matched = visitMatchRec(stop, ctx.recs);
  if (matched) return { kind: "matched", rec: matched, visited: matched.status === "visited" };
  const draft = newRecFromStop(stop, ctx.city);
  return draft ? { kind: "create", draft, visited: false } : { kind: "none" };
}

/** Max distance between a located stop and a located saved recommendation for a visit match. */
export const VISIT_MATCH_MAX_KM = 0.3;

/**
 * The saved recommendation a stop's visit should mark, for the "היינו כאן" decision only (map
 * locations still come from stopSavedRecLocation unchanged). A stop without its own point:
 * exactly stopSavedRecLocation. A stop with its own point: the same name-signature and city rules
 * (stopSavedRecLocation run on the stop without its point), limited to saved recommendations
 * within VISIT_MATCH_MAX_KM of the stop's point; only a single match counts.
 */
export function visitMatchRec<R extends SavedRecLocation>(stop: VisitStop, recs: readonly R[]): R | null {
  const own = resolveDayLocation(stop);
  if (!own) return stopSavedRecLocation(stop, recs);
  const near = recs.filter((r) => {
    const p = resolveDayLocation(r);
    return !!p && haversine({ lat: own.lat, lon: own.lng }, { lat: p.lat, lon: p.lng }) <= VISIT_MATCH_MAX_KM;
  });
  if (near.length === 0) return null;
  return stopSavedRecLocation({ ...stop, latitude: null, longitude: null, google_maps_url: null }, near);
}

/**
 * A new recommendation from a stop: name from the title (else the place name before its first
 * comma), food → food and anything else → attraction, location_name as the address, the stop's
 * own point only (never a borrowed one), the day's city. Null when there is no name at all.
 */
export function newRecFromStop(stop: VisitStop, city?: string | null): NewRecFromStop | null {
  const loc = stop.location_name?.trim() ?? "";
  const head = loc.split(",")[0]?.trim() ?? "";
  const name = stop.title?.trim() || head;
  if (!name) return null;
  const point = resolveDayLocation(stop);
  return {
    name,
    type: stop.entry_type === "food" ? "food" : "attraction",
    address: loc || null,
    city: city?.trim() || null,
    latitude: point?.lat ?? null,
    longitude: point?.lng ?? null,
    google_maps_url: stop.google_maps_url?.trim() || null,
    photo_url: stop.photo_url?.trim() || null,
  };
}

/** "טוקיו · שינג׳וקו" → "טוקיו". Returns "" when no clear city can be read (a day's city_label). */
export function cityFromLabel(label: string | null | undefined): string {
  const first = (label ?? "").split(/[·|,/]|\s-\s/)[0]?.trim() ?? "";
  return first.length >= 2 ? first : "";
}
