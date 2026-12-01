import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { useDays, useHotels, useRecs } from "@/hooks/use-trip";
import {
  addRecommendationToDayNear,
  removeDayEntry,
  type AddToDayResult,
} from "@/lib/recommendations";

type RecArg = Parameters<typeof addRecommendationToDayNear>[0];

/**
 * Shared "הוסף ליום" for the recommendations screen, "לידכם" and every DaySuggestionPicker host:
 * `add` places the recommendation (after the nearest stop ≤ 3 km, by time when one is chosen,
 * otherwise at the end) using the trip's cached days/hotels/recommendations; `announce` shows
 * "נוסף אחרי {stop}" / "נוסף ליום" with "בטל" (removes only the inserted entry).
 */
export function useAddRecToDay() {
  const qc = useQueryClient();
  const { data: days = [] } = useDays();
  const { data: hotels = [] } = useHotels();
  const { data: recs = [] } = useRecs();

  const refresh = useCallback(() => {
    qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
    qc.invalidateQueries({ queryKey: ["day-entries"] });
    qc.invalidateQueries({ queryKey: ["linked-recs"] });
  }, [qc]);

  const add = useCallback(
    (rec: RecArg, dayId: string, time?: string | null) =>
      addRecommendationToDayNear(rec, dayId, {
        time,
        ctx: { date: days.find((d) => d.id === dayId)?.date, hotels, recs },
      }),
    [days, hotels, recs],
  );

  const announce = useCallback(
    (res: AddToDayResult) => {
      refresh();
      const title = res.after ? `נוסף אחרי ${res.after.title}` : "נוסף ליום";
      toast.success(title, {
        action: {
          label: "בטל",
          onClick: async () => {
            try {
              await removeDayEntry(res.entryId);
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "שגיאה בביטול");
              return;
            }
            refresh();
          },
        },
      });
    },
    [refresh],
  );

  return { add, announce };
}
