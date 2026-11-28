import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { MapPin } from "lucide-react";
import { RatingSheet } from "@/components/RatingSheet";
import { useRecs } from "@/hooks/use-trip";
import { assertOnline } from "@/hooks/use-online";
import { markRecommendationVisited, restoreRecommendationStatus } from "@/lib/recommendations";
import { clearPendingNav, readPendingNav, writePendingNav, type PendingNav } from "@/lib/nearby-pending-nav";

export type VisitableRec = {
  id: string;
  name: string;
  status: "wishlist" | "visited" | "skipped";
  visited_at: string | null;
  rating: number | null;
  review: string | null;
};

type RatingTarget = { id: string; name: string; rating?: number; review?: string };

/**
 * Quick "היינו כאן" on an existing recommendation (status only — never a day entry, never a new
 * row): toast with "בטל", clears a pending "נווט" for the same place (restored on undo), then the
 * optional RatingSheet. Render `ratingSheet` somewhere that stays mounted while it is open.
 */
export function useMarkVisited(opts?: { onPendingNavChange?: (nav: PendingNav | null) => void }) {
  const qc = useQueryClient();
  const markingRef = useRef(new Set<string>());
  const [rating, setRating] = useState<RatingTarget | null>(null);
  const onPendingNavChange = opts?.onPendingNavChange;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
    qc.invalidateQueries({ queryKey: ["day-entries"] });
    qc.invalidateQueries({ queryKey: ["recs"] });
    qc.invalidateQueries({ queryKey: ["linked-recs"] });
  };

  const openRating = (rec: VisitableRec) =>
    setRating({ id: rec.id, name: rec.name, rating: rec.rating ?? undefined, review: rec.review ?? undefined });

  const markVisited = async (rec: VisitableRec) => {
    if (rec.status === "visited" || markingRef.current.has(rec.id) || !assertOnline()) return;
    markingRef.current.add(rec.id);
    const prev = { status: rec.status, visited_at: rec.visited_at };
    const pending = readPendingNav();
    const clearedNav = pending?.recId === rec.id ? pending : null;
    try {
      await markRecommendationVisited(rec);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "שגיאה בשמירה");
      return;
    } finally {
      markingRef.current.delete(rec.id);
    }
    if (clearedNav) {
      clearPendingNav();
      onPendingNavChange?.(null);
    }
    refresh();
    toast.success("✅ סומן שביקרתם", {
      action: {
        label: "בטל",
        onClick: async () => {
          try {
            await restoreRecommendationStatus(rec.id, prev);
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "שגיאה בביטול");
            return;
          }
          setRating((r) => (r?.id === rec.id ? null : r));
          // Put the cleared navigation back; the home expiry check drops it if it has aged out.
          if (clearedNav) {
            writePendingNav(clearedNav);
            onPendingNavChange?.(clearedNav);
          }
          refresh();
        },
      },
    });
    openRating(rec);
  };

  const ratingSheet = rating ? (
    <RatingSheet
      recId={rating.id}
      recName={rating.name}
      initialRating={rating.rating}
      initialReview={rating.review}
      onClose={() => setRating(null)}
    />
  ) : null;

  return { markVisited, openRating, ratingSheet };
}

/**
 * "היינו כאן" for a recommendation sheet/card, or a green "ביקרתם ✓" (tap: edit the rating) when
 * it is already visited. Reads the live row by id, so it reflects updates without reopening.
 */
export function MarkVisitedButton({ recId, className = "" }: { recId: string; className?: string }) {
  const { data: recs } = useRecs();
  const live = (recs?.find((r) => r.id === recId) as VisitableRec | undefined) ?? null;
  const { markVisited, openRating, ratingSheet } = useMarkVisited();
  if (!live) return null;
  return (
    <>
      {live.status === "visited" ? (
        <button
          type="button"
          onClick={() => openRating(live)}
          aria-label={`ביקרתם ב${live.name} · עריכת דירוג`}
          data-mark-visited-done
          className={`${className} font-semibold text-action-visited`}
        >
          ביקרתם ✓
        </button>
      ) : (
        <button type="button" onClick={() => void markVisited(live)} data-mark-visited className={className}>
          <MapPin size={14} className="shrink-0 text-action-visited" aria-hidden="true" />
          היינו כאן
        </button>
      )}
      {ratingSheet}
    </>
  );
}
