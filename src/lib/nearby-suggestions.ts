import type { SelectedPlace } from "@/components/PlacesSearch";
import type { LatLng } from "./coords";
import { buildNearbyChips, coordsMapsUrl, type NearbyChip, type NearbyGooglePlace, type NearbySavedRec } from "./nearby-expense";

/** Saved recommendations are free to show, so they reach further than the 300 m Google search. */
export const SUGGEST_RADIUS_M = 1000;
export const SUGGEST_MAX_SAVED = 4;

export type SuggestRec = NearbySavedRec & { address?: string | null; city?: string | null; photo_url?: string | null };

/** Suggestions for an empty place field: saved ones first, then Google, each nearest first. */
export function nearbySuggestions(user: LatLng, recs: SuggestRec[], google: NearbyGooglePlace[]): NearbyChip[] {
  return buildNearbyChips({ user, recs, google, radiusM: SUGGEST_RADIUS_M, maxSaved: SUGGEST_MAX_SAVED });
}

const REC_PRIMARY_TYPE: Record<string, string> = { food: "restaurant", hotel: "lodging", attraction: "tourist_attraction" };

/** A suggestion as the place the field reports. A saved one carries its recommendation id. */
export function suggestionPlace(chip: NearbyChip, recs: SuggestRec[], google: NearbyGooglePlace[]): SelectedPlace {
  const base = { name: chip.name, latitude: chip.point.lat, longitude: chip.point.lng, google_maps_url: chip.mapsUrl };
  if (chip.kind === "saved") {
    const rec = recs.find((r) => r.id === chip.recId);
    return {
      ...base,
      address: rec?.address ?? rec?.city ?? "",
      city: rec?.city ?? null,
      photo_url: rec?.photo_url ?? null,
      primaryType: REC_PRIMARY_TYPE[chip.recType] ?? null,
      placeId: rec?.provider === "google" ? rec.provider_place_id ?? undefined : undefined,
      recId: chip.recId,
    };
  }
  return {
    ...base,
    address: chip.shortAddress ?? "",
    city: null,
    photo_url: null,
    primaryType: google.find((g) => g.id === chip.placeId)?.primaryType ?? null,
    placeId: chip.placeId,
  };
}

/** The device's position itself; it has no place name, so only a location update offers it. */
export function herePlace(p: LatLng): SelectedPlace {
  return { name: "המיקום הנוכחי", address: "", latitude: p.lat, longitude: p.lng, google_maps_url: coordsMapsUrl(p), photo_url: null, city: null };
}
