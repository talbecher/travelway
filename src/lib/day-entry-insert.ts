import { supabase } from "@/integrations/supabase/client";
import type { TablesInsert } from "@/integrations/supabase/types";
import {
  compareDayEntryOrder,
  planDayInsert,
  planDayInsertAfter,
  type DayOrderEntry,
  type InsertPlan,
} from "@/lib/day-insert-order";

async function readDayOrder(dayId: string): Promise<DayOrderEntry[]> {
  const { data, error } = await supabase
    .from("day_entries")
    .select("id, entry_type, time_of_day, display_order")
    .eq("day_id", dayId)
    .order("display_order")
    .order("created_at");
  if (error) throw error;
  return (data ?? [])
    .map((d) => ({
      id: d.id,
      entry_type: d.entry_type,
      time_of_day: d.time_of_day,
      display_order: d.display_order,
    }))
    .sort(compareDayEntryOrder);
}

async function applyPlanAndInsert(
  row: Omit<TablesInsert<"day_entries">, "display_order">,
  plan: InsertPlan,
): Promise<string> {
  // Shift from the end backwards, one row at a time: if a write fails midway the
  // existing rows still keep their relative order (a gap, never a tie).
  for (const u of [...plan.updates].sort((a, b) => b.display_order - a.display_order)) {
    const { error } = await supabase
      .from("day_entries")
      .update({ display_order: u.display_order })
      .eq("id", u.id);
    if (error) throw error;
  }

  const { data, error } = await supabase
    .from("day_entries")
    .insert({ ...row, display_order: plan.display_order })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

/**
 * Single insert path for a new stop on a day: reads the day's current order fresh,
 * places the stop by its time (see planDayInsert), shifts only the rows after the
 * insertion point, then inserts. Callers invalidate queries once afterwards, so the
 * list re-renders a single time with the final order.
 */
export async function insertDayEntry(
  row: Omit<TablesInsert<"day_entries">, "display_order">,
): Promise<void> {
  const existing = await readDayOrder(row.day_id);
  await applyPlanAndInsert(row, planDayInsert(existing, { time_of_day: row.time_of_day ?? null }));
}

/** The anchor stop is no longer on the day (deleted or moved meanwhile). */
export class DayAnchorMissingError extends Error {
  constructor() {
    super("התחנה כבר לא ביום הזה");
    this.name = "DayAnchorMissingError";
  }
}

/**
 * Inserts a new stop immediately after `afterEntryId` on the same day (see planDayInsertAfter):
 * reads the order fresh, shifts only the rows after the anchor, inserts, and returns the new id
 * (for undo). Throws DayAnchorMissingError when the anchor is not on the day any more.
 */
export async function insertDayEntryAfter(
  row: Omit<TablesInsert<"day_entries">, "display_order">,
  afterEntryId: string,
): Promise<string> {
  const existing = await readDayOrder(row.day_id);
  const plan = planDayInsertAfter(existing, afterEntryId);
  if (!plan) throw new DayAnchorMissingError();
  return applyPlanAndInsert(row, plan);
}

/** A day row with the fields needed to resolve its read-time point (see stopReadLocation). */
export type DayEntryGeoRow = DayOrderEntry & {
  title: string;
  latitude: number | string | null;
  longitude: number | string | null;
  google_maps_url: string | null;
  location_name: string | null;
  linked_recommendation_id: string | null;
  linked_hotel_id: string | null;
};

/**
 * "Add to day" placement for a new stop:
 * - with a time → by time (planDayInsert / insertIndexByTime), as before;
 * - without a time → right after the stop `chooseAnchor` returns (planDayInsertAfter), or at the
 *   end when it returns null.
 * Reads the day fresh, shifts only rows after the insertion point, inserts, and returns the new id
 * and the anchor used (null when placed by time or appended).
 */
export async function insertDayEntryNear(
  row: Omit<TablesInsert<"day_entries">, "display_order">,
  chooseAnchor: (ordered: DayEntryGeoRow[]) => { id: string; title: string } | null,
): Promise<{ id: string; after: { id: string; title: string } | null }> {
  const { data, error } = await supabase
    .from("day_entries")
    .select(
      "id, entry_type, time_of_day, display_order, title, latitude, longitude, google_maps_url, location_name, linked_recommendation_id, linked_hotel_id",
    )
    .eq("day_id", row.day_id)
    .order("display_order")
    .order("created_at");
  if (error) throw error;
  const ordered = ((data ?? []) as DayEntryGeoRow[]).slice().sort(compareDayEntryOrder);
  if (row.time_of_day) {
    const id = await applyPlanAndInsert(row, planDayInsert(ordered, { time_of_day: row.time_of_day }));
    return { id, after: null };
  }
  const anchor = chooseAnchor(ordered);
  const plan = anchor ? planDayInsertAfter(ordered, anchor.id) : null;
  const id = await applyPlanAndInsert(row, plan ?? planDayInsert(ordered, { time_of_day: null }));
  return { id, after: plan && anchor ? anchor : null };
}
