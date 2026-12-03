import type { NearbyGooglePlace } from "./nearby-expense";

/**
 * Places API (New) Nearby Search for the quick expense "לידך עכשיו" row.
 * One request: 300 m circle, up to 10 results ranked by distance, minimal field mask.
 */
export const NEARBY_SEARCH_URL = "https://places.googleapis.com/v1/places:searchNearby";
export const NEARBY_FIELD_MASK =
  "places.displayName,places.id,places.location,places.primaryType,places.googleMapsUri,places.shortFormattedAddress";
export const NEARBY_SEARCH_RADIUS_M = 300;
export const NEARBY_SEARCH_MAX = 10;

export type NearbySearchResponse = { places: NearbyGooglePlace[]; error?: string };

export function parseNearbyInput(input: unknown): { lat: number; lng: number } {
  const i = input as { lat?: unknown; lng?: unknown } | null;
  const lat = Number(i?.lat);
  const lng = Number(i?.lng);
  if (typeof i?.lat !== "number" || typeof i?.lng !== "number") throw new Error("lat/lng required");
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180)
    throw new Error("invalid lat/lng");
  return { lat, lng };
}

type ApiPlace = {
  id?: string;
  displayName?: { text?: string };
  location?: { latitude?: number; longitude?: number };
  primaryType?: string;
  googleMapsUri?: string;
  shortFormattedAddress?: string;
};

export async function fetchNearbyPlaces(
  apiKey: string | undefined,
  at: { lat: number; lng: number },
  fetchImpl: typeof fetch = fetch,
): Promise<NearbySearchResponse> {
  if (!apiKey) return { places: [], error: "missing_api_key" };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetchImpl(NEARBY_SEARCH_URL, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": apiKey,
        "X-Goog-FieldMask": NEARBY_FIELD_MASK,
      },
      body: JSON.stringify({
        locationRestriction: {
          circle: { center: { latitude: at.lat, longitude: at.lng }, radius: NEARBY_SEARCH_RADIUS_M },
        },
        maxResultCount: NEARBY_SEARCH_MAX,
        rankPreference: "DISTANCE",
        languageCode: "he",
      }),
    });
    clearTimeout(timeout);
    if (!res.ok) {
      console.error("[searchNearbyPlaces] http", res.status);
      return { places: [], error: "upstream_error" };
    }
    const json = (await res.json()) as { places?: ApiPlace[] };
    const places: NearbyGooglePlace[] = [];
    for (const p of json.places ?? []) {
      const name = p.displayName?.text?.trim();
      const lat = p.location?.latitude;
      const lng = p.location?.longitude;
      if (!p.id || !name || typeof lat !== "number" || typeof lng !== "number") continue;
      places.push({
        id: p.id,
        name,
        latitude: lat,
        longitude: lng,
        primaryType: p.primaryType ?? null,
        googleMapsUri: p.googleMapsUri ?? null,
        shortAddress: p.shortFormattedAddress ?? null,
      });
    }
    return { places: places.slice(0, NEARBY_SEARCH_MAX) };
  } catch (e) {
    clearTimeout(timeout);
    console.error("[searchNearbyPlaces] error", e instanceof Error ? e.name : "unknown");
    return { places: [], error: "network_error" };
  }
}
