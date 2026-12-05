import { supabase } from "@/integrations/supabase/client";
import { getActiveTripId } from "@/lib/constants";
import {
  nightHotelFor,
  resolveDayLocation,
  stopReadLocation,
  type NightHotel,
  type SavedRecLocation,
} from "@/lib/day-location";
import { insertDayEntry, insertDayEntryAfter, insertDayEntryNear } from "@/lib/day-entry-insert";
import { nearestStopForInsert } from "@/lib/day-near-insert";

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

/** Read-time location context of the target day (same sources as the day screen). */
export type DayLocationContext = {
  /** The day's date (YYYY-MM-DD), for tonight's hotel. */
  date: string | null | undefined;
  hotels: readonly NightHotel[];
  /** The trip's saved recommendations: linked-rec points and the name-only saved-rec match. */
  recs: readonly SavedRecLocation[];
};

export type AddToDayResult = { entryId: string; after: { id: string; title: string } | null; timed: boolean };

/**
 * "הוסף ליום" from the recommendations screen, "לידכם" and the day picker.
 * - With `time`: placed by that time (insertIndexByTime), as for any timed stop.
 * - Without: right after the day's geographically nearest stop (nearestStopForInsert, ≤ 3 km),
 *   with stop points resolved exactly like the day screen (stopReadLocation, incl. the saved-rec
 *   match); otherwise appended at the end as before.
 * Returns the new day entry id (for undo) and the anchor stop, if any.
 */
export async function addRecommendationToDayNear(
  rec: RecForDay,
  dayId: string,
  opts: { time?: string | null; ctx: DayLocationContext },
): Promise<AddToDayResult> {
  const time = opts.time?.trim() || null;
  const recPoint = resolveDayLocation(rec);
  const nightHotel = nightHotelFor(opts.ctx.hotels, opts.ctx.date);
  const recsById = new Map(opts.ctx.recs.map((r) => [r.id, r]));
  const { id, after } = await insertDayEntryNear(recDayEntryRow(rec, dayId, time), (ordered) =>
    nearestStopForInsert(
      ordered.map((e) => ({
        id: e.id,
        title: e.title,
        linked_recommendation_id: e.linked_recommendation_id,
        point: resolveDayLocation(
          e,
          stopReadLocation(e, {
            linkedRec: e.linked_recommendation_id ? recsById.get(e.linked_recommendation_id) ?? null : null,
            hotels: opts.ctx.hotels,
            nightHotel,
            recs: opts.ctx.recs,
          }),
        ),
      })),
      recPoint,
      { recId: rec.id },
    ),
  );
  return { entryId: id, after, timed: !!time };
}

/**
 * Adds a saved recommendation from the stop's map:
 * - without a time → immediately after the stop `afterEntryId` (display_order), untimed so
 *   "sort by time" leaves it in place;
 * - with a time → placed by that time like any timed stop (insertDayEntry), so a later timed
 *   stop between the anchor and that time stays before it.
 * Returns the new day entry id (for undo) and whether it was placed by time.
 */
export async function addRecommendationAfterStop(
  rec: RecForDay,
  dayId: string,
  afterEntryId: string,
  time: string | null,
): Promise<{ entryId: string; byTime: boolean }> {
  const row = recDayEntryRow(rec, dayId, time);
  if (time) return { entryId: await insertDayEntry(row), byTime: true };
  return { entryId: await insertDayEntryAfter(row, afterEntryId), byTime: false };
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

/** A recommendation's visit fields, as "לא ביקרנו" clears them and its undo puts them back. */
export type RecVisitState = {
  status: "wishlist" | "visited" | "skipped";
  visited_at: string | null;
  rating: number | null;
  review: string | null;
};

/**
 * "לא ביקרנו": status → wishlist and rating, review and visit time cleared. Returns the fields the
 * row had just before, read from the row itself, for an exact undo.
 */
export async function unvisitRecommendation(recId: string): Promise<RecVisitState> {
  const { data, error } = await supabase
    .from("recommendations")
    .select("status, visited_at, rating, review")
    .eq("id", recId)
    .single();
  if (error) throw error;
  const prev = data as RecVisitState;
  const { error: upErr } = await supabase
    .from("recommendations")
    .update({ status: "wishlist", visited_at: null, rating: null, review: null })
    .eq("id", recId);
  if (upErr) throw upErr;
  return prev;
}

/** Undo for "לא ביקרנו": puts back status, visit time, rating and review. */
export async function restoreRecommendationVisit(recId: string, prev: RecVisitState): Promise<void> {
  const { error } = await supabase
    .from("recommendations")
    .update({ status: prev.status, visited_at: prev.visited_at, rating: prev.rating, review: prev.review })
    .eq("id", recId);
  if (error) throw error;
}

/** Sets (or clears, with null) a day stop's link to a recommendation. */
export async function setStopLinkedRecommendation(entryId: string, recId: string | null): Promise<void> {
  const { error } = await supabase.from("day_entries").update({ linked_recommendation_id: recId }).eq("id", entryId);
  if (error) throw error;
}

/** A new recommendation, already visited, from a day stop's fields (stop-visit newRecFromStop). */
export async function createVisitedRecommendation(
  draft: {
    name: string;
    type: RecType;
    address: string | null;
    city: string | null;
    latitude: number | null;
    longitude: number | null;
    google_maps_url: string | null;
    photo_url: string | null;
  },
  tripId: string = getActiveTripId(),
): Promise<{ id: string; name: string; status: "visited"; visited_at: string; rating: null; review: null }> {
  const visited_at = new Date().toISOString();
  const { data, error } = await supabase
    .from("recommendations")
    .insert({ trip_id: tripId, ...draft, status: "visited", visited_at })
    .select("id, name")
    .single();
  if (error) throw error;
  return { id: data.id, name: data.name, status: "visited", visited_at, rating: null, review: null };
}

/** Undo of createVisitedRecommendation (its day-stop link is cleared first by the caller). */
export async function deleteRecommendation(recId: string): Promise<void> {
  const { error } = await supabase.from("recommendations").delete().eq("id", recId);
  if (error) throw error;
}
