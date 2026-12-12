import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useDays, useExpenses, useHotels, useRecs, useTrip } from "@/hooks/use-trip";
import { useActiveTripId } from "@/hooks/use-active-trip";
import { useActiveVersion } from "@/hooks/use-versions";
import { useTodayKey } from "@/hooks/use-today-key";
import { useSummaryLocal } from "@/hooks/use-summary-local";
import { buildTripSummary, dayStopPoints, flightDatesOf, type NamedPoint, type SummaryStop, type TripSummary } from "@/lib/trip-summary";
import type { VisitRec, VisitStopRow } from "@/lib/trip-visits";

export type SummaryEntryRow = SummaryStop & VisitStopRow & { display_order: number | null; created_at: string | null };

/** Every stop of the active trip + version with the fields the read-time location needs. Read-only. */
export function useTripStops() {
  const tripId = useActiveTripId();
  const { version } = useActiveVersion(tripId);
  return useQuery({
    // Shares the ["day-entries-summary", tripId, versionId] prefix so itinerary edits refresh it.
    queryKey: ["day-entries-summary", tripId, version?.id ?? null, "trip-summary"],
    enabled: !!tripId && !!version?.id,
    queryFn: async (): Promise<Record<string, SummaryEntryRow[]>> => {
      const PAGE = 1000;
      const map: Record<string, SummaryEntryRow[]> = {};
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from("day_entries")
          .select(
            "id, day_id, entry_type, title, location_name, latitude, longitude, google_maps_url, photo_url, linked_recommendation_id, linked_hotel_id, display_order, created_at, recommendations(latitude, longitude, google_maps_url), itinerary_days!inner(trip_id, version_id)",
          )
          .eq("itinerary_days.trip_id", tripId)
          .eq("itinerary_days.version_id", version!.id)
          .order("display_order")
          .order("created_at")
          .order("id")
          .range(from, from + PAGE - 1);
        if (error) throw error;
        const rows = (data ?? []) as unknown as SummaryEntryRow[];
        for (const e of rows) (map[e.day_id] ||= []).push(e);
        if (rows.length < PAGE) break;
      }
      return map;
    },
  });
}

/** The summary of the active trip, with this device's "לא נספר" choices applied. */
export function useTripSummaryData() {
  const tripId = useActiveTripId();
  const tripQ = useTrip();
  const daysQ = useDays();
  const recsQ = useRecs();
  const hotelsQ = useHotels();
  const expensesQ = useExpenses();
  const stopsQ = useTripStops();
  const today = useTodayKey();
  const local = useSummaryLocal(tripId);

  const trip = tripQ.data;
  const days = daysQ.data;
  const stops = stopsQ.data;
  const recs = recsQ.data;
  const hotels = hotelsQ.data;
  const expenses = expensesQ.data;

  const pointsByDayId = useMemo<Record<string, NamedPoint[]>>(
    () => dayStopPoints(days ?? [], stops ?? {}, recs ?? [], hotels ?? []),
    [days, stops, recs, hotels],
  );

  const summary = useMemo<TripSummary | null>(() => {
    if (!trip) return null;
    const d = days ?? [];
    return buildTripSummary({
      trip,
      days: d,
      pointsByDayId,
      flightDates: flightDatesOf(d, stops ?? {}),
      recs: (recs ?? []) as unknown as VisitRec[],
      expenses: expenses ?? [],
      today,
      stopsByDayId: stops ?? {},
      excluded: local.excluded,
    });
  }, [trip, days, stops, recs, expenses, today, pointsByDayId, local.excluded]);

  const loading =
    tripQ.isLoading || daysQ.isLoading || recsQ.isLoading || expensesQ.isLoading || (stopsQ.isLoading && stopsQ.fetchStatus === "fetching");

  return {
    tripId,
    trip,
    summary,
    loading,
    recs: (recs ?? []) as unknown as VisitRec[],
    stopsByDayId: stops ?? {},
    pointsByDayId,
    local,
  };
}
