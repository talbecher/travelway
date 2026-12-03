import type { LatLng } from "./coords";
import { haversine, nearestSavedPlaces } from "./geo";
import type { StoredLocation } from "./day-location";

/**
 * "לידך עכשיו" chips for the quick expense form. Pure: merge, de-duplicate, order and
 * type→category mapping. No React, no network.
 */

export const NEARBY_RADIUS_M = 300;
export const NEARBY_MAX_SAVED = 2;
export const NEARBY_MAX_GOOGLE = 6;
/** A Google place within this distance of a shown saved rec with the same name is the same place. */
export const NEARBY_DUP_M = 50;
export const NEARBY_CACHE_TTL_MS = 10 * 60 * 1000;

export type NearbyCategory = "food" | "shopping" | "attraction";

/** A place as returned by the server's Nearby Search wrapper. */
export type NearbyGooglePlace = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  primaryType: string | null;
  googleMapsUri: string | null;
  shortAddress: string | null;
};

export type NearbySavedRec = StoredLocation & {
  id: string;
  name: string;
  type: string;
  provider?: string | null;
  provider_place_id?: string | null;
};

export type NearbyChip =
  | {
      kind: "saved";
      key: string;
      recId: string;
      name: string;
      distanceM: number;
      point: LatLng;
      mapsUrl: string;
      recType: string;
    }
  | {
      kind: "google";
      key: string;
      placeId: string;
      name: string;
      distanceM: number;
      point: LatLng;
      mapsUrl: string;
      typeLabel: string | null;
      category: NearbyCategory | null;
      shortAddress: string | null;
    };

/** Coordinate link that `parseLatLngFromMapsUrl` reads back. */
export function coordsMapsUrl(p: LatLng): string {
  const r = (n: number) => Math.round(n * 1e6) / 1e6;
  return `https://www.google.com/maps/search/?api=1&query=${r(p.lat)},${r(p.lng)}`;
}

const FOOD_RE = /(restaurant|food|meal_|diner|bistro|brasserie|steak_house|sushi|ramen|pizza|burger|izakaya|buffet|deli$|^bar$|_bar$|pub$|wine_bar|food_court)/;
const CAFE_RE = /(cafe|coffee|tea_house|bakery|dessert|ice_cream|confectionery|cafeteria|juice|donut|bagel|chocolate|candy)/;
const SHOP_RE = /(store|shop$|_shop|shopping|mall|market|supermarket|grocery|boutique|department|outlet|pharmacy|drugstore|bookstore|florist)/;
const ATTRACTION_RE = /(attraction|museum|park|garden|temple|shrine|church|mosque|synagogue|place_of_worship|landmark|monument|castle|palace|zoo|aquarium|gallery|observation|viewpoint|historical|cultural|tourist|national_park|beach|plaza|amusement|theme_park|stadium|theater|theatre|memorial|botanical|scenic|hiking|ski)/;

/** Short Hebrew label and expense category for a Google `primaryType`. Unknown → nulls. */
export function nearbyTypeInfo(primaryType: string | null | undefined): {
  label: string | null;
  category: NearbyCategory | null;
} {
  const t = (primaryType ?? "").toLowerCase().trim();
  if (!t || /(parking|station|lodging|hotel|atm|bank)/.test(t)) return { label: null, category: null };
  // Order matters: "coffee_shop" is a cafe before it is a shop; "food_store" is a shop.
  if (CAFE_RE.test(t) && !/(store|supermarket|market)/.test(t)) return { label: "קפה", category: "food" };
  if (SHOP_RE.test(t)) return { label: "חנות", category: "shopping" };
  if (FOOD_RE.test(t)) return { label: "מסעדה", category: "food" };
  if (ATTRACTION_RE.test(t)) return { label: "אטרקציה", category: "attraction" };
  return { label: null, category: null };
}

/** Saved rec type → expense category (inverse of categoryToRecType). */
export function recTypeToExpenseCategory(type: string | null | undefined): "food" | "attraction" | "accommodation" | null {
  if (type === "food") return "food";
  if (type === "attraction") return "attraction";
  if (type === "hotel") return "accommodation";
  return null;
}

/** The picked chip's category applies only while the user has not chosen one themselves. */
export function categoryAfterPick<C extends string>(current: C, userChose: boolean, picked: C | null): C {
  if (userChose || !picked) return current;
  return picked;
}

function normName(s: string): string {
  return s.toLowerCase().normalize("NFKC").replace(/\s+/g, " ").trim();
}

function metres(a: LatLng, b: LatLng): number {
  return haversine({ lat: a.lat, lon: a.lng }, { lat: b.lat, lon: b.lng }) * 1000;
}

function validPoint(lat: unknown, lng: unknown): LatLng | null {
  const la = Number(lat);
  const ln = Number(lng);
  if (!Number.isFinite(la) || !Number.isFinite(ln)) return null;
  if (la < -90 || la > 90 || ln < -180 || ln > 180 || (la === 0 && ln === 0)) return null;
  return { lat: la, lng: ln };
}

/**
 * Up to `maxSaved` saved recs within `radiusM` (⭐, nearest first), then up to `maxGoogle`
 * Google places nearest first. A Google place is dropped when it repeats a shown saved rec:
 * the same Google place id, or the same name less than NEARBY_DUP_M apart.
 */
export function buildNearbyChips(input: {
  user: LatLng;
  recs: NearbySavedRec[];
  google: NearbyGooglePlace[];
  radiusM?: number;
  maxSaved?: number;
  maxGoogle?: number;
}): NearbyChip[] {
  const radiusM = input.radiusM ?? NEARBY_RADIUS_M;
  const maxSaved = input.maxSaved ?? NEARBY_MAX_SAVED;
  const maxGoogle = input.maxGoogle ?? NEARBY_MAX_GOOGLE;

  const saved: Extract<NearbyChip, { kind: "saved" }>[] = nearestSavedPlaces(input.recs, input.user, "all", Infinity)
    .filter((n) => n.distance * 1000 <= radiusM)
    .slice(0, maxSaved)
    .map((n) => ({
      kind: "saved" as const,
      key: `rec:${n.rec.id}`,
      recId: n.rec.id,
      name: n.rec.name,
      distanceM: Math.round(n.distance * 1000),
      point: n.point,
      mapsUrl: n.rec.google_maps_url?.trim() || coordsMapsUrl(n.point),
      recType: n.rec.type,
    }));

  const savedPlaceIds = new Set<string>();
  for (const s of saved) {
    const rec = input.recs.find((r) => r.id === s.recId);
    if (rec?.provider_place_id) savedPlaceIds.add(rec.provider_place_id);
  }

  const seen = new Set<string>();
  const google: Extract<NearbyChip, { kind: "google" }>[] = [];
  for (const g of input.google) {
    if (!g?.id || seen.has(g.id)) continue;
    const name = (g.name ?? "").trim();
    const point = validPoint(g.latitude, g.longitude);
    if (!name || !point) continue;
    const distanceM = Math.round(metres(input.user, point));
    if (distanceM > radiusM) continue;
    if (savedPlaceIds.has(g.id)) continue;
    const n = normName(name);
    if (saved.some((s) => normName(s.name) === n && metres(s.point, point) < NEARBY_DUP_M)) continue;
    seen.add(g.id);
    const info = nearbyTypeInfo(g.primaryType);
    google.push({
      kind: "google",
      key: `g:${g.id}`,
      placeId: g.id,
      name,
      distanceM,
      point,
      mapsUrl: g.googleMapsUri?.trim() || coordsMapsUrl(point),
      typeLabel: info.label,
      category: info.category,
      shortAddress: g.shortAddress ?? null,
    });
  }
  google.sort((a, b) => a.distanceM - b.distanceM);
  return [...saved, ...google.slice(0, maxGoogle)];
}

/** Cache key: position rounded to ~100 m (3 decimals of latitude ≈ 111 m). */
export function nearbyCacheKey(p: LatLng): string {
  return `${p.lat.toFixed(3)},${p.lng.toFixed(3)}`;
}

export type NearbyCache = Map<string, { at: number; places: NearbyGooglePlace[] }>;

export function readNearbyCache(cache: NearbyCache, p: LatLng, now: number, ttlMs = NEARBY_CACHE_TTL_MS): NearbyGooglePlace[] | null {
  const hit = cache.get(nearbyCacheKey(p));
  if (!hit) return null;
  if (now - hit.at >= ttlMs) {
    cache.delete(nearbyCacheKey(p));
    return null;
  }
  return hit.places;
}

export function writeNearbyCache(cache: NearbyCache, p: LatLng, places: NearbyGooglePlace[], now: number): void {
  cache.set(nearbyCacheKey(p), { at: now, places });
}

/** Distance label for a chip, in metres (chips are always within the radius). */
export function nearbyDistanceLabel(m: number): string {
  return `${Math.max(0, Math.round(m))} מ׳`;
}
