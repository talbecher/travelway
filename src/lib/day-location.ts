import type { LatLng } from "./coords";

export type StoredLocation = {
  latitude?: number | string | null;
  longitude?: number | string | null;
  google_maps_url?: string | null;
};

const NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;

function coordinate(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string" || !NUMBER.test(value.trim())) return null;
  const number = Number(value.trim());
  return Number.isFinite(number) ? number : null;
}

function pair(latitude: unknown, longitude: unknown): LatLng | null {
  const lat = coordinate(latitude), lng = coordinate(longitude);
  if (lat == null || lng == null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  // Preserve DayMap's existing unset-location sentinel, keeping pins and sheets aligned.
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

/** Destination coordinates only. Never read @, ll or center (map viewport). */
export function explicitMapsCoordinates(value: string | null | undefined): LatLng | null {
  if (!value) return null;
  const text = value.trim();
  if (/[\\\u0000-\u0020]/.test(text) || /%(?![\da-f]{2})/i.test(text)) return null;
  try {
    const url = new URL(text);
    const trusted = ["google.com", "www.google.com", "maps.google.com", "www.google.co.jp", "www.google.co.uk"];
    if (!trusted.includes(url.hostname) || !["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) return null;
    if (!/^\/maps(?:\/|$)/.test(url.pathname) && url.hostname !== "maps.google.com") return null;
    const candidates: LatLng[] = [];
    for (const key of ["query", "q", "destination"]) {
      const values = url.searchParams.getAll(key);
      if (values.length > 1) return null;
      for (const val of values) {
        const parts = val.split(",");
        const coords = parts.length === 2 ? pair(parts[0], parts[1]) : null;
        // A present non-coordinate destination is not evidence of a location.
        if (!coords) return null;
        candidates.push(coords);
      }
    }
    const path = decodeURIComponent(url.pathname);
    for (const match of path.matchAll(/!3d([^!\/]+)!4d([^!\/]+)(?=!|\/|$)/g)) {
      const coords = pair(match[1], match[2]);
      if (!coords) return null;
      candidates.push(coords);
    }
    const first = candidates[0];
    if (!first || candidates.some((p) => p.lat !== first.lat || p.lng !== first.lng)) return null;
    return first;
  } catch {
    return null;
  }
}

/** Pure read-time resolution; the source rows remain untouched. */
export function resolveDayLocation(stop: StoredLocation, recommendation?: StoredLocation | null): LatLng | null {
  return pair(stop.latitude, stop.longitude)
    ?? explicitMapsCoordinates(stop.google_maps_url)
    ?? (recommendation ? pair(recommendation.latitude, recommendation.longitude)
      ?? explicitMapsCoordinates(recommendation.google_maps_url) : null);
}

/** Invalid or absent positions never participate in Nearby distance/order. */
export function locationDistanceKm(origin: StoredLocation, destination: StoredLocation): number | null {
  const a = resolveDayLocation(origin), b = resolveDayLocation(destination);
  if (!a || !b) return null;
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}
export type DayEndpointStop = StoredLocation & { entry_type?: string | null; location_name?: string | null };
export type DayEndpoint =
  | { kind: "coords"; lat: number; lng: number; query: string }
  | { kind: "text"; query: string };

/**
 * Navigation endpoint: resolved coordinates first, otherwise the saved place name (text-only directions, no estimates).
 * A note joins the route only with real coordinates (its own, or a linked/matched hotel); a note's free text never does.
 */
export function dayEndpoint(stop: DayEndpointStop, recommendation?: StoredLocation | null): DayEndpoint | null {
  const c = resolveDayLocation(stop, recommendation);
  if (c) return { kind: "coords", lat: c.lat, lng: c.lng, query: `${c.lat},${c.lng}` };
  if (stop.entry_type === "note") return null;
  const name = stop.location_name?.trim();
  return name ? { kind: "text", query: name } : null;
}

export function endpointDirectionsUrl(from: DayEndpoint, to: DayEndpoint, mode: string): string {
  const p = new URLSearchParams({ api: "1", origin: from.query, destination: to.query, travelmode: mode });
  return `https://www.google.com/maps/dir/?${p.toString()}`;
}

export type NightHotel = StoredLocation & {
  id: string;
  hotel_name?: string | null;
  city?: string | null;
  checkin_date?: string | null;
  checkout_date?: string | null;
};

/** The single hotel covering this night (checkin <= date < checkout); ambiguous or missing → null. */
export function nightHotelFor<T extends NightHotel>(hotels: readonly T[], date: string | null | undefined): T | null {
  if (!date) return null;
  const covering = hotels.filter((h) => !!h.checkin_date && !!h.checkout_date && h.checkin_date <= date && date < h.checkout_date);
  return covering.length === 1 ? covering[0] : null;
}

const GENERIC_PLACE_WORDS = new Set([
  "hotel", "hotels", "inn", "the", "and", "by", "of", "at", "ryokan", "hostel", "resort", "stay", "apartment", "apartments", "guesthouse", "מלון",
]);

function normalizedText(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Distinctive name tokens: normalized words minus generic lodging words and the given (city) words. */
export function placeSignature(text: string | null | undefined, drop: readonly string[] = []): string[] {
  if (!text) return [];
  const skip = new Set(drop);
  const tokens = normalizedText(text).split(" ").filter((t) => t && !GENERIC_PLACE_WORDS.has(t) && !skip.has(t));
  return [...new Set(tokens)];
}

/**
 * Text names the hotel: same normalized name, or one name signature (2+ distinctive words, city words ignored)
 * fully contained in the other. A partial area overlap ("Okazaki / Shijo") is not a match. No geocoding.
 */
export function textMatchesHotel(text: string | null | undefined, hotel: Pick<NightHotel, "hotel_name" | "city">): boolean {
  const name = hotel.hotel_name?.trim();
  if (!text?.trim() || !name) return false;
  if (normalizedText(text) === normalizedText(name)) return true;
  const city = placeSignature(hotel.city);
  const s = placeSignature(text, city), h = placeSignature(name, city);
  const within = (a: string[], b: string[]) => a.length >= 2 && a.every((t) => b.includes(t));
  return within(s, h) || within(h, s);
}

/**
 * Read-time hotel location for a stop with no location of its own: an explicitly linked hotel wins;
 * otherwise tonight's hotel when the stop's place name or title matches it. Rows are never written.
 */
export function stopHotelLocation<T extends NightHotel>(
  stop: StoredLocation & { linked_hotel_id?: string | null; linked_recommendation_id?: string | null; location_name?: string | null; title?: string | null },
  hotels: readonly T[],
  nightHotel: T | null,
): T | null {
  if (stop.linked_hotel_id) return hotels.find((h) => h.id === stop.linked_hotel_id) ?? null;
  if (stop.linked_recommendation_id || !nightHotel || resolveDayLocation(stop)) return null;
  return textMatchesHotel(stop.location_name, nightHotel) || textMatchesHotel(stop.title, nightHotel) ? nightHotel : null;
}
