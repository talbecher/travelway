import { locationDistanceKm } from "./day-location";
import type { LatLng } from "./coords";

/** Approximate area a place search leans towards. Never the user's own position. */
export type SearchArea = { lat: number; lng: number; radiusM: number };

/** Google's limit for a locationBias circle. */
export const MAX_AREA_RADIUS_M = 50_000;
export const MIN_AREA_RADIUS_M = 5_000;

/** Two decimals: about one kilometer. */
const round2 = (n: number) => Math.round(n * 100) / 100 + 0;

/**
 * The area of the day's stops: a rounded center and a radius (whole kilometers) that covers them.
 * null without located stops, and when they are too far apart for one area to mean anything
 * (a travel day): the search then runs as before.
 */
export function daySearchArea(points: LatLng[]): SearchArea | null {
  if (points.length === 0) return null;
  const lats = points.map((p) => p.lat), lngs = points.map((p) => p.lng);
  const lat = round2((Math.min(...lats) + Math.max(...lats)) / 2);
  const lng = round2((Math.min(...lngs) + Math.max(...lngs)) / 2);
  const center = { latitude: lat, longitude: lng };
  let km = 0;
  for (const p of points) {
    const d = locationDistanceKm(center, { latitude: p.lat, longitude: p.lng });
    if (d == null) return null;
    km = Math.max(km, d);
  }
  const radiusM = Math.max(MIN_AREA_RADIUS_M, Math.ceil(km) * 1000);
  return radiusM > MAX_AREA_RADIUS_M ? null : { lat, lng, radiusM };
}

/** Server-side check of the optional area. Missing → null; bad values throw; the center is rounded again. */
export function parseSearchArea(input: unknown): SearchArea | null {
  if (input == null) return null;
  const { lat, lng, radiusM } = input as Record<string, unknown>;
  const inRange = (v: unknown, min: number, max: number): v is number =>
    typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
  if (!inRange(lat, -90, 90) || !inRange(lng, -180, 180) || !inRange(radiusM, 1, MAX_AREA_RADIUS_M))
    throw new Error("invalid area");
  return { lat: round2(lat), lng: round2(lng), radiusM: Math.round(radiusM) };
}

/** Request body part: a bias, never a restriction, so places in other cities are still found. */
export function areaBias(area: SearchArea | null) {
  if (!area) return {};
  return {
    locationBias: { circle: { center: { latitude: area.lat, longitude: area.lng }, radius: area.radiusM } },
  };
}
