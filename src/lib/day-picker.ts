import { type LatLng } from "@/lib/coords";
import { suggestDayForRec, type DaySuggestion, type GeoEntry, type SuggestDay } from "@/lib/day-suggest";

/**
 * "Add to day" picker plan (pure). While the trip is active (today falls within its days), past days
 * are split out (shown only behind a collapsed "earlier days") and never suggested. Days that already
 * hold the recommendation are reported for the notice, marked in the list and never suggested.
 */

export type PlanDay = SuggestDay;

export type DayPickerPlan<D extends PlanDay> = {
  tripActive: boolean;
  /** Today and later while the trip is active; every day otherwise. Original order. */
  mainDays: D[];
  /** Days before today while the trip is active; empty otherwise. Original order. */
  pastDays: D[];
  /** Days (any, past included) that already link this recommendation, by day_number. */
  alreadyInDays: D[];
  alreadyInDayIds: Set<string>;
  suggestion: DaySuggestion | null;
};

/** The trip is active when today is between its first and last day (inclusive). */
export function isTripActive(days: Array<{ date: string }>, today: string): boolean {
  if (days.length === 0) return false;
  let min = days[0].date;
  let max = days[0].date;
  for (const d of days) {
    if (d.date < min) min = d.date;
    if (d.date > max) max = d.date;
  }
  return min <= today && today <= max;
}

export function splitDaysByToday<D extends { date: string }>(days: D[], today: string): { tripActive: boolean; mainDays: D[]; pastDays: D[] } {
  const tripActive = isTripActive(days, today);
  if (!tripActive) return { tripActive, mainDays: days, pastDays: [] };
  return {
    tripActive,
    mainDays: days.filter((d) => d.date >= today),
    pastDays: days.filter((d) => d.date < today),
  };
}

export function daysContainingRec(recId: string, days: Array<{ id: string }>, entriesByDay: Record<string, GeoEntry[]>): Set<string> {
  const ids = new Set<string>();
  for (const d of days) {
    if ((entriesByDay[d.id] ?? []).some((e) => e.linked_recommendation_id === recId)) ids.add(d.id);
  }
  return ids;
}

/**
 * @param entriesByDay null while the day entries are not (successfully) loaded: no suggestion and no
 * "already" information, but the day split still applies.
 */
export function planDayPicker<D extends PlanDay>(
  point: LatLng | null,
  recId: string,
  days: D[],
  entriesByDay: Record<string, GeoEntry[]> | null,
  today: string,
): DayPickerPlan<D> {
  const { tripActive, mainDays, pastDays } = splitDaysByToday(days, today);
  if (!entriesByDay) {
    return { tripActive, mainDays, pastDays, alreadyInDays: [], alreadyInDayIds: new Set(), suggestion: null };
  }
  const alreadyInDayIds = daysContainingRec(recId, days, entriesByDay);
  const alreadyInDays = days
    .filter((d) => alreadyInDayIds.has(d.id))
    .sort((a, b) => a.day_number - b.day_number || a.date.localeCompare(b.date));
  // Suggest only among today and later days (all days when the trip is not active); suggestDayForRec
  // already skips days that hold the rec.
  const { suggestion } = suggestDayForRec(point, recId, mainDays, entriesByDay);
  return { tripActive, mainDays, pastDays, alreadyInDays, alreadyInDayIds, suggestion };
}
