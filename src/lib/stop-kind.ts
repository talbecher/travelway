import type { StoredLocation } from "./day-location";
import { stopPoint } from "./home-stop-location";

/** What the navigation helpers read from a stop (the read-time location is attached by withReadLocations). */
export type StopKindInput = StoredLocation & {
  linked_location?: StoredLocation | null;
  recommendations?: StoredLocation | null;
};

/**
 * A stop you can navigate to: it has a resolved point (its own, a linked recommendation / hotel,
 * a saved recommendation it names) or a saved Google Maps link. A place name alone
 * (`location_name`) is not enough. Same rule as the home "ניווט" button (stopNavTarget + canNavigate).
 */
export function isNavigable(entry: StopKindInput): boolean {
  return stopPoint(entry) != null || !!entry.google_maps_url?.trim();
}

/**
 * Types that must carry a location when they are added or edited. Notes, transport and flights
 * are exempt: a journey has no single destination point (with a location they are ordinary stops).
 */
export function requiresLocation(entryType: string): boolean {
  return entryType === "attraction" || entryType === "food" || entryType === "hotel_checkin" || entryType === "shopping";
}

/** Splits a day's entries into navigable stops and everything else, keeping the order. */
export function splitNavigable<T extends StopKindInput>(entries: readonly T[]): { stops: T[]; asides: T[] } {
  const stops: T[] = [];
  const asides: T[] = [];
  for (const entry of entries) (isNavigable(entry) ? stops : asides).push(entry);
  return { stops, asides };
}

/** A place-type stop (attraction, food, lodging) with nothing to navigate to: the day screen's "חסר מיקום" badge. */
export function missingLocation(entry: StopKindInput & { entry_type: string }): boolean {
  return requiresLocation(entry.entry_type) && !isNavigable(entry);
}
