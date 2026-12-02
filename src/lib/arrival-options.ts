import type { LatLng } from "./coords";
import { haversine } from "./geo";

/** Google Maps reads this text as the device's own position (used when we have no fix). */
export const CURRENT_LOCATION_QUERY = "Current Location";

export const MY_LOCATION_ID = "me";

/** One end of an arrival leg: "my location", another stop of the day, or tonight's hotel. */
export type ArrivalPoint = {
  id: string;
  kind: "me" | "stop" | "hotel";
  /** Full name (links, Rome2Rio/Navitime names). */
  name: string;
  /** Short chip label. */
  label: string;
  time?: string | null;
  /** Null only for "me" without a position fix. */
  point: LatLng | null;
};

export type OriginStop = { id: string; title: string; time_of_day?: string | null; point: LatLng | null };
export type OriginHotel = { id: string; name: string; point: LatLng | null };

const SHORT_LABEL_MAX = 22;

export function shortLabel(text: string, max = SHORT_LABEL_MAX): string {
  const t = text.trim().replace(/\s+/g, " ");
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

const samePoint = (a: LatLng, b: LatLng) => Math.abs(a.lat - b.lat) < 1e-5 && Math.abs(a.lng - b.lng) < 1e-5;

/**
 * The "מ-" choices for one target stop, in order: "המיקום שלי" first (default), then the day's
 * other stops that have a point (day order), then tonight's hotel. Stops/hotel at the target's
 * own point are skipped, and the hotel is skipped when a listed stop already sits on it.
 */
export function arrivalOrigins(input: {
  targetId: string;
  targetPoint: LatLng;
  stops: readonly OriginStop[];
  hotel?: OriginHotel | null;
  myPoint?: LatLng | null;
}): ArrivalPoint[] {
  const out: ArrivalPoint[] = [
    { id: MY_LOCATION_ID, kind: "me", name: "המיקום שלי", label: "המיקום שלי", point: input.myPoint ?? null },
  ];
  for (const s of input.stops) {
    if (s.id === input.targetId || !s.point || samePoint(s.point, input.targetPoint)) continue;
    out.push({ id: s.id, kind: "stop", name: s.title.trim(), label: shortLabel(s.title), time: s.time_of_day ?? null, point: s.point });
  }
  const h = input.hotel;
  if (h?.point && !samePoint(h.point, input.targetPoint) && !out.some((o) => o.point && samePoint(o.point, h.point!))) {
    out.push({ id: `hotel:${h.id}`, kind: "hotel", name: h.name.trim(), label: shortLabel(h.name), point: h.point });
  }
  return out;
}

/** "אל" is the target unless reversed (⇄ "מכאן אל…"), which swaps the two ends. */
export function arrivalLeg(origin: ArrivalPoint, target: ArrivalPoint, reversed: boolean): { from: ArrivalPoint; to: ArrivalPoint } {
  return reversed ? { from: target, to: origin } : { from: origin, to: target };
}

const query = (p: ArrivalPoint) => (p.point ? `${p.point.lat},${p.point.lng}` : CURRENT_LOCATION_QUERY);

export function rome2rioUrl(from: string, to: string): string {
  const encode = (s: string) => encodeURIComponent(s.trim().replace(/\s+/g, "-"));
  return `https://www.rome2rio.com/map/${encode(from)}/${encode(to)}`;
}

export function navitimeUrl(a: LatLng, b: LatLng, fromName?: string, toName?: string): string {
  const params = new URLSearchParams();
  params.set("start", `${a.lat},${a.lng}`);
  if (fromName?.trim()) params.set("start_name", fromName.trim());
  params.set("goal", `${b.lat},${b.lng}`);
  if (toName?.trim()) params.set("goal_name", toName.trim());
  return `https://japantravel.navitime.com/en/area/jp/route/result/?${params.toString()}`;
}

export type ArrivalLinks = {
  walking: string;
  transit: string;
  /** Both ends located. */
  rome2rio: string | null;
  /** Japan only, both ends located. */
  navitime: string | null;
  /** Straight-line km, both ends located. */
  km: number | null;
  /** An end is "my location" without a fix, so Google resolves it as "Current Location". */
  usesCurrentLocation: boolean;
};

/**
 * The segment sheet's link set for any two points. An end without a point (only "me" without a
 * fix) becomes Google's "Current Location"; services that need coordinates are then omitted.
 */
export function arrivalLinks(from: ArrivalPoint, to: ArrivalPoint, opts: { isJapan?: boolean } = {}): ArrivalLinks {
  const dir = (mode: string) => {
    const p = new URLSearchParams({ api: "1", origin: query(from), destination: query(to), travelmode: mode });
    return `https://www.google.com/maps/dir/?${p.toString()}`;
  };
  const both = from.point && to.point ? { a: from.point, b: to.point } : null;
  // "המיקום שלי" is not a place name Rome2Rio/Navitime understand: send coordinates for it.
  const named = (p: ArrivalPoint) => (p.kind === "me" ? "" : p.name);
  return {
    walking: dir("walking"),
    transit: dir("transit"),
    rome2rio: both
      ? named(from) && named(to)
        ? rome2rioUrl(named(from), named(to))
        : `https://www.rome2rio.com/map/${both.a.lat},${both.a.lng}/${both.b.lat},${both.b.lng}`
      : null,
    navitime: both && opts.isJapan ? navitimeUrl(both.a, both.b, named(from), named(to)) : null,
    km: both ? haversine({ lat: both.a.lat, lon: both.a.lng }, { lat: both.b.lat, lon: both.b.lng }) : null,
    usesCurrentLocation: !from.point || !to.point,
  };
}
