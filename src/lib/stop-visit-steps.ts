import type { NewRecFromStop, StopVisitPlan } from "./stop-visit";

/** A recommendation as the quick-visit flow reads it (MarkVisited's VisitableRec). */
export type StepRec = {
  id: string;
  name: string;
  status: "wishlist" | "visited" | "skipped";
  visited_at: string | null;
  rating: number | null;
  review: string | null;
};

/** The writes a stop visit needs (injected so the sequence is testable without a database). */
export type StopVisitApi = {
  markVisited: (rec: { id: string; visited_at?: string | null }) => Promise<void>;
  restoreStatus: (recId: string, prev: { status: StepRec["status"]; visited_at: string | null }) => Promise<void>;
  link: (entryId: string, recId: string | null) => Promise<void>;
  create: (draft: NewRecFromStop) => Promise<StepRec>;
  remove: (recId: string) => Promise<void>;
};

export type StopVisitSteps = {
  key: string;
  write: () => Promise<StepRec>;
  undo: (rec: StepRec) => Promise<void>;
};

/**
 * Write + exact undo for an unlinked stop's "היינו כאן" (stopVisitPlan "matched" / "create"):
 *  - matched: mark the saved recommendation visited, then link the stop (a failed link restores
 *    the status). Undo: unlink, then restore the previous status and visit time.
 *  - create: insert a visited recommendation from the stop, then link (a failed link deletes it).
 *    Undo: unlink, then delete the new recommendation.
 * Linked stops, already-visited ones and "none" have no steps (null): the caller uses the plain
 * quick visit or the rating editor.
 */
export function stopVisitSteps(entryId: string, plan: StopVisitPlan<StepRec>, api: StopVisitApi): StopVisitSteps | null {
  const key = `stop:${entryId}`;
  if (plan.kind === "matched" && !plan.visited) {
    const rec = plan.rec;
    const prev = { status: rec.status, visited_at: rec.visited_at };
    return {
      key,
      write: async () => {
        await api.markVisited(rec);
        try {
          await api.link(entryId, rec.id);
        } catch (e) {
          await api.restoreStatus(rec.id, prev).catch(() => {});
          throw e;
        }
        return { ...rec, status: "visited" };
      },
      undo: async () => {
        await api.link(entryId, null);
        await api.restoreStatus(rec.id, prev);
      },
    };
  }
  if (plan.kind === "create") {
    const draft = plan.draft;
    return {
      key,
      write: async () => {
        const rec = await api.create(draft);
        try {
          await api.link(entryId, rec.id);
        } catch (e) {
          await api.remove(rec.id).catch(() => {});
          throw e;
        }
        return rec;
      },
      undo: async (rec) => {
        await api.link(entryId, null);
        await api.remove(rec.id);
      },
    };
  }
  return null;
}
