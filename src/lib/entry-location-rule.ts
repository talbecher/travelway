import { resolveDayLocation, type StoredLocation } from "./day-location";
import { isNavigable, requiresLocation, type StopKindInput } from "./stop-kind";

/**
 * What a place form has when the user presses save: the point it resolved (search result, Maps link
 * or typed link), the Maps link text, and the linked recommendation's location, if one is linked.
 * A saved Maps link counts even when it holds no coordinates (it is navigable).
 */
export function formHasLocation(form: {
  point?: { lat: number; lng: number } | null;
  mapsUrl?: string | null;
  linked?: StoredLocation | null;
}): boolean {
  return !!form.point || !!form.mapsUrl?.trim() || (!!form.linked && resolveDayLocation(form.linked) != null);
}

/** Did the stored entry have a place to navigate to (its own, or its linked recommendation's)? */
export function storedHadLocation(existing: StopKindInput, linked?: StoredLocation | null): boolean {
  return isNavigable({ ...existing, linked_location: linked ?? existing.linked_location ?? null });
}

/**
 * Save rule for a stop form.
 * - A type that needs a location (attraction, food, lodging) and a form without one → "ask-note":
 *   offer to save it as a note instead.
 * - Editing an old entry that never had a location is never blocked: only an edit that removes a
 *   location the entry had asks.
 * - Notes, transport and flights are exempt.
 */
export function locationSaveRule(input: {
  entryType: string;
  hasLocation: boolean;
  /** null when adding; otherwise whether the stored entry had a location. */
  existing: { hadLocation: boolean } | null;
}): "ok" | "ask-note" {
  if (!requiresLocation(input.entryType) || input.hasLocation) return "ok";
  if (!input.existing) return "ask-note";
  return input.existing.hadLocation ? "ask-note" : "ok";
}
