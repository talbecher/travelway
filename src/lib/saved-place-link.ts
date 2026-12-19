import { stopNamesLinkedRec } from "./stop-rec-link";

/**
 * saved_place_id from a pasted AI answer. It links a stop to a saved place only when the id is one
 * of this trip's recommendations (the map holds only rows read for this trip) and the stop still
 * names that place (stopNamesLinkedRec, the #36 rule). The location always comes from the saved
 * place, never from the AI. Pure.
 */
export type SavedPlaceRec = {
  id: string;
  name: string;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  google_maps_url: string | null;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isSavedPlaceId = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v.trim());

export function resolveSavedPlace(
  entry: { title: string; location_name: string | null; saved_place_id?: string | null },
  tripPlaces: ReadonlyMap<string, SavedPlaceRec>,
): SavedPlaceRec | null {
  const id = entry.saved_place_id?.trim().toLowerCase();
  if (!id || !isSavedPlaceId(id)) return null;
  const rec = tripPlaces.get(id);
  if (!rec) return null;
  return stopNamesLinkedRec({ title: entry.title, location_name: entry.location_name }, { name: rec.name, city: rec.city }) ? rec : null;
}

/** The trip's places keyed by lowercase id. */
export function savedPlaceMap(rows: SavedPlaceRec[]): Map<string, SavedPlaceRec> {
  return new Map(rows.map((r) => [r.id.toLowerCase(), r]));
}

/** The location fields a linked stop takes from its saved place. */
export function savedPlaceLocation(rec: SavedPlaceRec) {
  const ok = rec.latitude != null && rec.longitude != null && Number.isFinite(rec.latitude) && Number.isFinite(rec.longitude);
  return {
    latitude: ok ? Number(rec.latitude) : null,
    longitude: ok ? Number(rec.longitude) : null,
    google_maps_url: rec.google_maps_url ?? null,
  };
}
