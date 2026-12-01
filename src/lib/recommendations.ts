import { supabase } from "@/integrations/supabase/client";
import { getActiveTripId } from "@/lib/constants";
import { resolveDayLocation } from "@/lib/day-location";
import { insertDayEntry, insertDayEntryAfter } from "@/lib/day-entry-insert";

export type RecType = "food" | "attraction" | "hotel";

export function categoryToRecType(cat: string): RecType | null {
  if (cat === "food") return "food";
  if (cat === "attraction") return "attraction";
  if (cat === "accommodation") return "hotel";
  return null;
}

export function recTypeToEntryType(t: string): "food" | "attraction" | "hotel_checkin" {
  if (t === "food") return "food";
  if (t === "hotel") return "hotel_checkin";
  return "attraction";
}

export function recTypeIcon(t: string): string {
  if (t === "food") return "🍜";
  if (t === "hotel") return "🏨";
  return "⛩";
}

export async function saveRecommendation(input: {
  type: RecType;
  name: string;
  city?: string | null;
  address?: string | null;
  google_maps_url?: string | null;
  notes?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  provider?: string | null;
  provider_place_id?: string | null;
}): Promise<string> {
  const coords = resolveDayLocation(input);
  const { data, error } = await supabase
    .from("recommendations")
    .insert({
      trip_id: getActiveTripId(),
      type: input.type,
      name: input.name,
      city: input.city || null,
      address: input.address || null,
      google_maps_url: input.google_maps_url || null,
      notes: input.notes || null,
      latitude: coords?.lat ?? null,
      longitude: coords?.lng ?? null,
      provider: input.provider ?? null,
      provider_place_id: input.provider_place_id ?? null,
    })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

type RecForDay = {
  id: string;
  type: string;
  name: string;
  city: string | null;
  address?: string | null;
  google_maps_url: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  photo_url?: string | null;
};

/** The day_entries row (without position) for a saved recommendation, linked back to it. */
function recDayEntryRow(rec: RecForDay, dayId: string, time: string | null = null) {
  const coords = resolveDayLocation(rec);
  return {
    day_id: dayId,
    entry_type: recTypeToEntryType(rec.type),
    title: rec.name,
    location_name: rec.address || [rec.name, rec.city].filter(Boolean).join(", "),
    google_maps_url: rec.google_maps_url,
    icon_emoji: recTypeIcon(rec.type),
    linked_recommendation_id: rec.id,
    latitude: coords?.lat ?? null,
    longitude: coords?.lng ?? null,
    photo_url: rec.photo_url ?? null,
    time_of_day: time,
  };
}

export async function addRecommendationToDay(rec: RecForDay, dayId: string): Promise<void> {
  // No time on a saved recommendation → appended at the end (insertDayEntry's rule).
  await insertDayEntry(recDayEntryRow(rec, dayId));
}

/**
 * Adds a saved recommendation to the day immediately after the stop `afterEntryId`
 * (display_order), optionally with a time (null keeps it untimed so "sort by time" leaves it
 * in place). Returns the new day entry id, for undo.
 */
export async function addRecommendationAfterStop(
  rec: RecForDay,
  dayId: string,
  afterEntryId: string,
  time: string | null,
): Promise<string> {
  return insertDayEntryAfter(recDayEntryRow(rec, dayId, time), afterEntryId);
}

/** Undo for "add after stop": removes only the day entry that was just inserted. */
export async function removeDayEntry(entryId: string): Promise<void> {
  const { error } = await supabase.from("day_entries").delete().eq("id", entryId);
  if (error) throw error;
}

/**
 * "היינו כאן" on an existing recommendation: status → visited, keeping the first visit time.
 * Never inserts, so marking a saved place visited cannot create a duplicate.
 */
export async function markRecommendationVisited(rec: { id: string; visited_at?: string | null }): Promise<void> {
  const { error } = await supabase
    .from("recommendations")
    .update({ status: "visited", visited_at: rec.visited_at ?? new Date().toISOString() })
    .eq("id", rec.id);
  if (error) throw error;
}

/** Undo for a quick "היינו כאן": puts back the status and visit time the row had before. */
export async function restoreRecommendationStatus(
  recId: string,
  prev: { status: "wishlist" | "visited" | "skipped"; visited_at: string | null },
): Promise<void> {
  const { error } = await supabase
    .from("recommendations")
    .update({ status: prev.status, visited_at: prev.visited_at })
    .eq("id", recId);
  if (error) throw error;
}
