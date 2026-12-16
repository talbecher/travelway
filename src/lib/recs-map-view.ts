/**
 * Initial view of the recommendations map (pure; no Leaflet so it is unit-testable and safe in SSR).
 *
 * Priority: user position (zoom 15, ~1 km around) → recommendations in today's city (active trip only)
 * → the previous "fit all pins" behavior. Near-me mode fits the selected radius around the user.
 */

export type MapLatLng = { lat: number; lng: number };
export type ViewPin = MapLatLng & { city: string | null };

/** Zoom used when centering on the user's position (~1 km radius on a phone screen). */
export const USER_ZOOM = 15;
export const SINGLE_PIN_ZOOM = 15;
/** Nothing to show and no known trip country: the world, never one specific city. */
export const DEFAULT_CENTER: MapLatLng = { lat: 25, lng: 10 };
export const DEFAULT_ZOOM = 3;

export type RecsMapView =
  | { kind: "user"; center: MapLatLng; zoom: number }
  | { kind: "radius"; center: MapLatLng; radiusM: number }
  | { kind: "city"; city: string; points: MapLatLng[] }
  | { kind: "fit"; points: MapLatLng[] }
  | { kind: "default"; center: MapLatLng; zoom: number };

function norm(s: string | null | undefined): string {
  return (s ?? "").trim().toLocaleLowerCase();
}

/** Parts of a day's city label ("Tokyo → Kyoto", "Osaka / Nara") that a rec city may match. */
function cityParts(label: string): string[] {
  const whole = norm(label);
  const parts = whole.split(/\s*(?:→|←|\/|,|·|&|\||\s-\s|–|—)\s*/).map((p) => p.trim()).filter(Boolean);
  return Array.from(new Set([whole, ...parts]));
}

export function cityMatches(recCity: string | null | undefined, dayCityLabel: string | null | undefined): boolean {
  const c = norm(recCity);
  if (!c || !norm(dayCityLabel)) return false;
  return cityParts(dayCityLabel!).includes(c);
}

/**
 * City label of today's day, only while the trip is active (a day exists with today's date).
 * `today` is a device-local YYYY-MM-DD.
 */
export function todayCityLabel(days: Array<{ date: string; city_label: string | null }>, today: string): string | null {
  const day = days.find((d) => d.date === today);
  const label = day?.city_label?.trim();
  return label ? label : null;
}

export function chooseRecsMapView(input: {
  pins: ViewPin[];
  userPos: MapLatLng | null;
  todayCity: string | null;
  mode?: "fit" | "radius";
  radiusM?: number;
  /** Empty-map view of the trip's country (destination-profile); the world when omitted. */
  fallback?: { center: MapLatLng; zoom: number } | null;
}): RecsMapView {
  const { pins, userPos, todayCity } = input;
  if (input.mode === "radius" && input.radiusM && userPos) {
    return { kind: "radius", center: userPos, radiusM: input.radiusM };
  }
  if (userPos) return { kind: "user", center: userPos, zoom: USER_ZOOM };
  if (todayCity) {
    const inCity = pins.filter((p) => cityMatches(p.city, todayCity));
    if (inCity.length > 0) return { kind: "city", city: todayCity, points: inCity.map(({ lat, lng }) => ({ lat, lng })) };
  }
  if (pins.length === 0) return { kind: "default", center: input.fallback?.center ?? DEFAULT_CENTER, zoom: input.fallback?.zoom ?? DEFAULT_ZOOM };
  return { kind: "fit", points: pins.map(({ lat, lng }) => ({ lat, lng })) };
}

/** Stable key: a provisional view (city/fit) is re-applied only when this changes. */
export function viewKey(v: RecsMapView): string {
  switch (v.kind) {
    case "user": return "user";
    // Near mode only gets a new position on an explicit locate/refresh tap, so following it is intended.
    case "radius": return `radius:${v.radiusM}:${v.center.lat},${v.center.lng}`;
    case "default": return "default";
    case "city":
    case "fit": return `${v.kind}:${v.points.map((p) => `${p.lat},${p.lng}`).join("|")}`;
  }
}
