import { useActiveTripId } from "@/hooks/use-active-trip";
import { useMarkVisited, type VisitableRec } from "@/components/MarkVisited";
import type { PendingNav } from "@/lib/nearby-pending-nav";
import {
  createVisitedRecommendation,
  deleteRecommendation,
  markRecommendationVisited,
  restoreRecommendationStatus,
  setStopLinkedRecommendation,
} from "@/lib/recommendations";
import type { StopVisitPlan } from "@/lib/stop-visit";
import { stopVisitSteps, type StopVisitApi } from "@/lib/stop-visit-steps";

/**
 * "היינו כאן" for a day stop (day screen and home stop sheet), by stopVisitPlan:
 *  - already visited (linked or matched) → the rating editor;
 *  - linked → the shared quick visit (useMarkVisited: toast with "בטל", rating, expense offer);
 *  - matched / create → the same toast, rating and offer, with stopVisitSteps' writes and exact undo.
 * Render `ratingSheet` somewhere that stays mounted while it is open.
 */
export function useStopVisit(opts?: { onPendingNavChange?: (nav: PendingNav | null) => void }) {
  const tripId = useActiveTripId();
  const { markVisited, markVisitedWith, openRating, ratingSheet } = useMarkVisited(opts);

  const api: StopVisitApi = {
    markVisited: markRecommendationVisited,
    restoreStatus: restoreRecommendationStatus,
    link: setStopLinkedRecommendation,
    create: (draft) => createVisitedRecommendation(draft, tripId),
    remove: deleteRecommendation,
  };

  const visitStop = async (entry: { id: string }, plan: StopVisitPlan<VisitableRec>) => {
    if (plan.kind === "none") return;
    if (plan.kind !== "create" && plan.visited) {
      openRating(plan.rec);
      return;
    }
    if (plan.kind === "linked") {
      await markVisited(plan.rec);
      return;
    }
    const steps = stopVisitSteps(entry.id, plan, api);
    if (steps) await markVisitedWith(steps.key, steps.write, steps.undo);
  };

  return { visitStop, ratingSheet };
}
