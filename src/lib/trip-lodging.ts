/**
 * Wizard screen 4 ("כבר סגרתם מלונות?"): hotels with city and dates, or just cities and nights.
 * Pure: checks, the day → city map written as itinerary_days.city_label when the trip is
 * created, and the hotel rows (the same payload HotelForm inserts for a new hotel).
 */
import { findConflictingHotels } from "@/lib/hotels";
import { addDaysISO, tripDayCount } from "@/lib/trip-create";

export type LodgingMode = "" | "hotels" | "cities";

export type WizardHotel = {
  /** Local key only (list rendering); never stored. */
  key: string;
  name: string;
  city: string;
  checkin: string;
  checkout: string;
  address: string;
  mapsUrl: string;
  lat: number | null;
  lng: number | null;
  /** From the Places pick; kept in memory only, never in the session draft. */
  photoUrl?: string | null;
};

export type CityNights = { city: string; nights: number };

const fmt = (d: string) => d.split("-").reverse().join(".");

/** Nights the trip has: one less than its days (the last day is the way home). */
export const tripNights = (start: string, end: string) => Math.max(0, tripDayCount(start, end) - 1);

/** The first problem with the hotel list, or null. An empty list is allowed (same as skipping). */
export function hotelsError(hotels: WizardHotel[], start: string, end: string): string | null {
  for (const h of hotels) {
    const label = h.name.trim() || "מלון בלי שם";
    if (!h.name.trim()) return "חסר שם למלון";
    if (!h.city.trim()) return `חסרה עיר למלון ${label}`;
    if (!h.checkin || !h.checkout) return `חסרים תאריכים למלון ${label}`;
    if (h.checkout <= h.checkin) return `ב${label} תאריך העזיבה צריך להיות אחרי תאריך ההגעה`;
    if (h.checkin < start || h.checkout > end) return `${label}: התאריכים מחוץ לטיול (${fmt(start)}–${fmt(end)})`;
  }
  for (let i = 0; i < hotels.length; i++) {
    const others = hotels.slice(i + 1).map((h) => ({ id: h.key, checkin_date: h.checkin, checkout_date: h.checkout, hotel_name: h.name }));
    const clash = findConflictingHotels(hotels[i].checkin, hotels[i].checkout, others);
    if (clash.length) return `${hotels[i].name.trim()} ו-${clash[0].hotel_name.trim()} חופפים בתאריכים`;
  }
  return null;
}

/** The first problem with the city list, or null. An empty list is allowed. */
export function citiesError(cities: CityNights[], start: string, end: string): string | null {
  for (const c of cities) {
    if (!c.city.trim()) return "חסר שם לעיר";
    if (!Number.isInteger(c.nights) || c.nights < 1) return `מספר הלילות ב${c.city.trim()} צריך להיות לפחות 1`;
  }
  const total = cities.reduce((s, c) => s + c.nights, 0);
  const max = tripNights(start, end);
  if (total > max) return `סך הלילות (${total}) גדול ממספר הלילות בטיול (${max})`;
  return null;
}

/**
 * date → city for each day of the trip: the city of the night that starts on that date. The
 * trip's last day (no night) keeps the previous day's city; other uncovered days stay null.
 */
function fillDays(start: string, end: string, night: Map<string, string>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  const n = tripDayCount(start, end);
  let prev: string | null = null;
  for (let i = 0; i < n; i++) {
    const d = addDaysISO(start, i);
    const city = night.get(d) ?? (d === end ? prev : null);
    out[d] = city;
    prev = night.get(d) ?? null;
  }
  return out;
}

/** Cities in order from the first day, each for its number of nights. */
export function cityByDateFromNights(start: string, end: string, cities: CityNights[]): Record<string, string | null> {
  const night = new Map<string, string>();
  let cursor = start;
  for (const c of cities) {
    for (let i = 0; i < c.nights; i++) {
      if (cursor > end) break;
      night.set(cursor, c.city.trim());
      cursor = addDaysISO(cursor, 1);
    }
  }
  return fillDays(start, end, night);
}

/** Each hotel's nights (check-in ≤ date < check-out) take its city. */
export function cityByDateFromHotels(start: string, end: string, hotels: WizardHotel[]): Record<string, string | null> {
  const night = new Map<string, string>();
  for (const h of hotels) {
    for (let d = h.checkin; d < h.checkout && d <= end; d = addDaysISO(d, 1)) night.set(d, h.city.trim());
  }
  return fillDays(start, end, night);
}

export function cityByDateFor(mode: LodgingMode, start: string, end: string, hotels: WizardHotel[], cities: CityNights[]) {
  if (mode === "hotels") return cityByDateFromHotels(start, end, hotels);
  if (mode === "cities") return cityByDateFromNights(start, end, cities);
  return {};
}

/** The row HotelForm inserts for a new hotel with no price (total 0, as there). */
export function hotelInsertRows(tripId: string, hotels: WizardHotel[]) {
  return hotels.map((h) => ({
    trip_id: tripId,
    hotel_name: h.name.trim(),
    type: "hotel" as const,
    city: h.city.trim() || null,
    address: h.address.trim() || null,
    checkin_date: h.checkin || null,
    checkout_date: h.checkout || null,
    price_per_night_ils: null,
    total_cost_ils: 0,
    cancellation_deadline: null,
    booking_platform: null,
    confirmation_url: null,
    notes: null,
    google_maps_url: h.mapsUrl.trim() || null,
    latitude: h.lat,
    longitude: h.lng,
    photo_url: h.photoUrl ?? null,
  }));
}
