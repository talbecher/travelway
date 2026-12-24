import { fmtDistance, haversine } from "./geo";

/**
 * "350 מ׳ ממך": straight-line distance from the device to a stop. Null when the position is too
 * rough to say (its error is over 100 m and larger than the distance itself).
 */
export function distanceFromUser(
  user: { lat: number; lng: number; accuracy: number | null },
  stop: { lat: number; lng: number },
): string | null {
  const km = haversine({ lat: user.lat, lon: user.lng }, { lat: stop.lat, lon: stop.lng });
  if (!Number.isFinite(km)) return null;
  const error = user.accuracy ?? 0;
  if (error > 100 && error > km * 1000) return null;
  return `${fmtDistance(km)} ממך`;
}
