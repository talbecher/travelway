import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { MapPin } from "lucide-react";
import { RatingSheet } from "@/components/RatingSheet";
import { useRecs } from "@/hooks/use-trip";
import { assertOnline, isOffline } from "@/hooks/use-online";
import { openQuickExpense } from "@/components/GlobalFab";
import { newVisitExpenseOffer, shouldOfferVisitExpense, type VisitExpenseOffer } from "@/lib/visit-expense-offer";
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

type RatingTarget = { id: string; name: string; rating?: number; review?: string; visit?: VisitExpenseOffer };

type ShownVisitOffer = VisitExpenseOffer & { toastId?: string | number };

/**
 * Shared "להוסיף הוצאה מ-{שם}?" after a visit's rating closes (saved or skipped): non-blocking,
 * bottom, auto-hides after 8s, once per visit, never offline or after undo. Opens the regular
 * quick-expense form with the place and recommendation prefilled.
 */
export function offerVisitExpense(visit: ShownVisitOffer, place: { name: string; recId: string }) {
  if (!shouldOfferVisitExpense(visit, { online: !isOffline(), placeName: place.name })) return;
  visit.offered = true;
  const placeName = place.name.trim();
  visit.toastId = toast(`להוסיף הוצאה מ-${placeName}?`, {
    position: "bottom-center",
    duration: 8000,
    action: {
      label: "הוסף הוצאה",
      onClick: () => {
        if (!assertOnline()) return;
        openQuickExpense({ placeName, recId: place.recId });
      },
    },
    cancel: { label: "✕", onClick: () => {} },
  });
}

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

  const openRating = (rec: VisitableRec, visit?: VisitExpenseOffer) =>
    setRating({ id: rec.id, name: rec.name, rating: rec.rating ?? undefined, review: rec.review ?? undefined, visit });

  /**
   * Shared run: `write` marks (or creates) the visited recommendation and returns it; `undo`
   * reverses exactly that write. `key` guards double taps while the write is in flight.
   */
  const runVisit = async (
    key: string,
    write: () => Promise<VisitableRec>,
    undo: (rec: VisitableRec) => Promise<void>,
  ) => {
    if (markingRef.current.has(key) || !assertOnline()) return;
    markingRef.current.add(key);
    const pending = readPendingNav();
    let rec: VisitableRec;
    try {
      rec = await write();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "שגיאה בשמירה");
      return;
    } finally {
      markingRef.current.delete(key);
    }
    const clearedNav = pending?.recId === rec.id ? pending : null;
    if (clearedNav) {
      clearPendingNav();
      onPendingNavChange?.(null);
    }
    refresh();
    const visit: ShownVisitOffer = newVisitExpenseOffer();
    toast.success("✅ סומן שביקרתם", {
      action: {
        label: "בטל",
        onClick: async () => {
          try {
            await undo(rec);
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "שגיאה בביטול");
            return;
          }
          visit.undone = true;
          if (visit.toastId != null) toast.dismiss(visit.toastId);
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
    openRating(rec, visit);
  };

  const markVisited = async (rec: VisitableRec) => {
    if (rec.status === "visited") return;
    const prev = { status: rec.status, visited_at: rec.visited_at };
    await runVisit(
      rec.id,
      async () => {
        await markRecommendationVisited(rec);
        return rec;
      },
      () => restoreRecommendationStatus(rec.id, prev),
    );
  };

  const ratingSheet = rating ? (
    <RatingSheet
      recId={rating.id}
      recName={rating.name}
      initialRating={rating.rating}
      initialReview={rating.review}
      onClose={(reason) => {
        const closed = rating;
        setRating(null);
        if (closed.visit && reason !== "unvisited") offerVisitExpense(closed.visit, { name: closed.name, recId: closed.id });
      }}
    />
  ) : null;

  return { markVisited, markVisitedWith: runVisit, openRating, ratingSheet };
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
