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

// ---------------------------------------------------------------------------------------------
// Read-time match of a stop that has only a place name to a saved recommendation of the trip.
// ---------------------------------------------------------------------------------------------

/**
 * Words that never identify a place on their own (temple/shrine suffixes, venue kinds, fillers).
 * Removed from a name signature; a name made only of these has no signature and never matches.
 */
const GENERIC_NAME_WORDS = new Set([
  "the", "of", "and", "a", "an", "at", "by", "de", "la", "le", "el", "del",
  "temple", "ji", "dera", "tera", "in", "shrine", "jinja", "jingu", "gu", "taisha", "jinjya",
  "park", "garden", "gardens", "museum", "station", "castle", "market", "street", "st", "road",
  "restaurant", "cafe", "coffee", "bar", "ramen", "sushi", "izakaya", "shop", "store", "hall",
  "tower", "bridge", "river", "lake", "mount", "mt", "center", "centre", "house", "square",
  "hotel", "hotels", "inn", "ryokan", "hostel", "resort", "ward", "ku", "city", "district",
  "old", "new", "main", "north", "south", "east", "west",
  "מקדש", "מסעדה", "פארק", "גן", "מוזיאון", "תחנה", "שוק", "רחוב", "טירה", "מלון", "בית", "קפה",
]);

/** NFKD, combining marks removed (ō→o), lower case, anything but letters/digits → space; tokens. */
export function placeNameTokens(text: string | null | undefined): string[] {
  if (!text) return [];
  return text
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

/**
 * Distinctive words of a place name: tokens minus `drop` (city words) minus generic words. Empty
 * when nothing distinctive is left or no remaining word has 3+ characters (too weak to match on).
 */
export function placeNameSignature(text: string | null | undefined, drop: Iterable<string> = []): string[] {
  const skip = new Set(drop);
  const sig = [...new Set(placeNameTokens(text).filter((t) => !skip.has(t) && !GENERIC_NAME_WORDS.has(t)))];
  return sig.some((t) => t.length >= 3) ? sig : [];
}

const within = (sig: string[], tokens: ReadonlySet<string>) => sig.length > 0 && sig.every((t) => tokens.has(t));

/** Saved recommendation fields the stop matcher reads. */
export type SavedRecLocation = StoredLocation & { id: string; name: string; city?: string | null };

/** Entry types that may borrow a saved recommendation's location by place name or title. */
const SAVED_MATCH_TYPES = new Set(["attraction", "food", "hotel_checkin"]);
/** Entry types that may borrow it by their place name (location_name) only; never by title. Flights never. */
const SAVED_MATCH_PLACE_ONLY_TYPES = new Set(["transport", "note"]);

/**
 * Read-time location for a stop that has none of its own and no linked recommendation or hotel:
 * the one saved recommendation of the trip whose name it names. Rules:
 *  - The stop is an attraction / food / hotel_checkin entry, or a transport / note entry (place
 *    name only, see below); flights never. It resolves to no point by itself
 *    (resolveDayLocation), and has no linked_recommendation_id and no linked_hotel_id.
 *  - Names compare as word sets after placeNameTokens (case, punctuation, diacritics such as
 *    ō→o ignored). City words (the stop's ", City" suffix and the recommendation's city) and
 *    generic words (temple, ji, shrine, station…) are dropped from signatures; a name left with
 *    nothing distinctive never matches.
 *  - Match: every signature word of the recommendation name is a word of the stop's
 *    location_name or title, or every signature word of the stop's place name (location_name
 *    before its first comma) or title is a word of the recommendation name.
 *    Transport and note entries match by their place name only (location_name before its first
 *    comma, both directions); their title is never used, since it is free text.
 *  - City: when the stop's location_name has a ", suffix" and the recommendation has a city, the
 *    recommendation's city words must all appear in the suffix (or a suffix part in the city).
 *  - Exactly one located match (recommendations at identical coordinates count as one); otherwise null.
 * Nothing is written. Callers apply it last: own point → linked rec → linked hotel → night hotel → this.
 */
export function stopSavedRecLocation<R extends SavedRecLocation>(
  stop: StoredLocation & {
    entry_type?: string | null;
    title?: string | null;
    location_name?: string | null;
    linked_recommendation_id?: string | null;
    linked_hotel_id?: string | null;
  },
  recs: readonly R[],
): R | null {
  const placeOnly = !!stop.entry_type && SAVED_MATCH_PLACE_ONLY_TYPES.has(stop.entry_type);
  if (!stop.entry_type || (!placeOnly && !SAVED_MATCH_TYPES.has(stop.entry_type))) return null;
  if (stop.linked_recommendation_id || stop.linked_hotel_id || resolveDayLocation(stop)) return null;
  const loc = stop.location_name?.trim() ?? "";
  const comma = loc.indexOf(",");
  const head = comma > 0 ? loc.slice(0, comma) : loc;
  const suffixParts = comma > 0
    ? loc.slice(comma + 1).split(",").map((p) => placeNameTokens(p)).filter((p) => p.length > 0)
    : [];
  const suffixTokens = new Set(suffixParts.flat());
  const locTokens = new Set(placeNameTokens(placeOnly ? head : loc));
  const titleTokens = new Set(placeOnly ? [] : placeNameTokens(stop.title));
  if (locTokens.size === 0 && titleTokens.size === 0) return null;

  const hits: Array<{ rec: R; point: LatLng }> = [];
  for (const rec of recs) {
    const point = resolveDayLocation(rec);
    if (!point) continue;
    const cityTokens = placeNameTokens(rec.city);
    const drop = [...cityTokens, ...suffixTokens];
    const recSig = placeNameSignature(rec.name, drop);
    if (recSig.length === 0) continue;
    const recTokens = new Set(placeNameTokens(rec.name));
    const named =
      within(recSig, locTokens) ||
      within(recSig, titleTokens) ||
      within(placeNameSignature(head, drop), recTokens) ||
      (!placeOnly && within(placeNameSignature(stop.title, drop), recTokens));
    if (!named) continue;
    if (cityTokens.length > 0 && suffixParts.length > 0) {
      const city = new Set(cityTokens);
      const fits = cityTokens.every((t) => suffixTokens.has(t)) || suffixParts.some((p) => p.every((t) => city.has(t)));
      if (!fits) continue;
    }
    hits.push({ rec, point });
  }
  const distinct = new Set(hits.map((h) => `${h.point.lat},${h.point.lng}`));
  return distinct.size === 1 ? hits[0].rec : null;
}

/**
 * The one read-time location source for a day stop (nothing is written), in priority order:
 * its linked recommendation, its linked hotel or tonight's matching hotel (stopHotelLocation),
 * then a single saved recommendation it names (stopSavedRecLocation). The stop's own point always
 * wins at resolve time, because resolveDayLocation reads the stop before this source.
 */
export function stopReadLocation<T extends NightHotel, R extends SavedRecLocation>(
  stop: StoredLocation & {
    entry_type?: string | null;
    title?: string | null;
    location_name?: string | null;
    linked_recommendation_id?: string | null;
    linked_hotel_id?: string | null;
  },
  ctx: { linkedRec?: StoredLocation | null; hotels: readonly T[]; nightHotel: T | null; recs: readonly R[] },
): StoredLocation | null {
  return (stop.linked_recommendation_id ? ctx.linkedRec ?? null : null)
    ?? stopHotelLocation(stop, ctx.hotels, ctx.nightHotel)
    ?? stopSavedRecLocation(stop, ctx.recs);
}
