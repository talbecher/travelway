/**
 * "סגירת טיול" (/summary/review): the writes behind ✓ for one place, each with an exact undo.
 * The database calls are injected (TripCloseApi) so the sequences are unit-tested without
 * Supabase; the screen passes the existing recommendations.ts helpers.
 *
 * ✓ for a place (a merged TripVisit, or a nearby wishlist recommendation):
 *  - with a recommendation: markRecommendationVisited with the day as visit time (unless it has
 *    one), then link the place's unlinked stops to it (#40 "matched"). Undo: unlink, then restore
 *    the previous status and visit time.
 *  - a stop without one: stopVisitSteps "create" on the first stop (#40/#41: a new visited
 *    recommendation from the stop, linked), then the place's other stops / expenses are linked to
 *    it. Undo: unlink them, then stopVisitSteps' undo (unlink + delete).
 *  - an expense without one (no stop): the same "create" with the expense as the "stop", and the
 *    link written on the expense (expenses.linked_recommendation_id).
 * Never a second recommendation for a place: the merge already resolved the place's saved
 * recommendation by link or the #36 name rule, and "create" runs only when there is none.
 */
import { newRecFromStop, type NewRecFromStop } from "./stop-visit";
import { stopVisitSteps, type StepRec } from "./stop-visit-steps";
import { expenseAsStop, type TripVisit, type VisitRec } from "./trip-visits";

export type TripCloseApi = {
  markVisited: (rec: { id: string; visited_at?: string | null }) => Promise<void>;
  restoreStatus: (recId: string, prev: { status: StepRec["status"]; visited_at: string | null }) => Promise<void>;
  linkStop: (entryId: string, recId: string | null) => Promise<void>;
  linkExpense: (expenseId: string, recId: string | null) => Promise<void>;
  create: (draft: NewRecFromStop) => Promise<StepRec>;
  remove: (recId: string) => Promise<void>;
};

export type CloseItem = Pick<TripVisit, "key" | "name" | "rec" | "visited" | "stops" | "expenses" | "date">;

export type CloseSteps = {
  key: string;
  /** Returns the recommendation now behind the place (for ⭐). */
  write: () => Promise<{ id: string; name: string; rating: number | null; review: string | null }>;
  undo: () => Promise<void>;
};

/** Visit time for a place marked on the review screen: midday of its day (device time zone). */
export function visitTimeOf(date: string | null): string | null {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0).toISOString();
}

const asStatus = (s: string): StepRec["status"] => (s === "visited" || s === "skipped" ? s : "wishlist");

/** A nearby wishlist recommendation as a place with no stops. */
export function nearbyItem(rec: VisitRec, date: string): CloseItem {
  return { key: `rec:${rec.id}`, name: rec.name, rec, visited: false, stops: [], expenses: [], date };
}

export function closeSteps(item: CloseItem, ctx: { city?: string | null }, api: TripCloseApi): CloseSteps | null {
  if (item.visited) return null;
  const rec = item.rec;
  if (rec) {
    const prev = { status: asStatus(rec.status), visited_at: rec.visited_at };
    const toLink = item.stops.filter((s) => !s.linked_recommendation_id).map((s) => s.id);
    const linked: string[] = [];
    return {
      key: item.key,
      write: async () => {
        await api.markVisited({ id: rec.id, visited_at: rec.visited_at ?? visitTimeOf(item.date) });
        try {
          for (const id of toLink) {
            await api.linkStop(id, rec.id);
            linked.push(id);
          }
        } catch (e) {
          for (const id of linked.splice(0).reverse()) await api.linkStop(id, null).catch(() => {});
          await api.restoreStatus(rec.id, prev).catch(() => {});
          throw e;
        }
        return { id: rec.id, name: rec.name, rating: rec.rating, review: rec.review };
      },
      undo: async () => {
        for (const id of linked.splice(0).reverse()) await api.linkStop(id, null);
        await api.restoreStatus(rec.id, prev);
      },
    };
  }

  // No recommendation: create one from the first stop (or the first expense) and link the rest.
  const first = item.stops[0] ?? null;
  const firstExpense = first ? null : (item.expenses[0] ?? null);
  const asStop = first ?? (firstExpense ? expenseAsStop(firstExpense) : null);
  if (!asStop) return null;
  const draft = newRecFromStop({ ...asStop, title: asStop.title || item.name }, ctx.city);
  if (!draft) return null;
  const entryId = first?.id ?? firstExpense!.id;
  const steps = stopVisitSteps(
    entryId,
    { kind: "create", draft, visited: false },
    {
      markVisited: api.markVisited,
      restoreStatus: api.restoreStatus,
      link: first ? api.linkStop : api.linkExpense,
      create: api.create,
      remove: api.remove,
    },
  )!;
  const rest: Array<{ kind: "stop" | "expense"; id: string }> = [
    ...item.stops.slice(first ? 1 : 0).map((s) => ({ kind: "stop" as const, id: s.id })),
    ...item.expenses.filter((x) => x.id !== firstExpense?.id && !x.linked_recommendation_id).map((x) => ({ kind: "expense" as const, id: x.id })),
  ];
  const link = (r: { kind: "stop" | "expense"; id: string }, recId: string | null) =>
    r.kind === "stop" ? api.linkStop(r.id, recId) : api.linkExpense(r.id, recId);
  let created: StepRec | null = null;
  const linked: typeof rest = [];
  return {
    key: item.key,
    write: async () => {
      created = await steps.write();
      try {
        for (const r of rest) {
          await link(r, created.id);
          linked.push(r);
        }
      } catch (e) {
        for (const r of linked.splice(0).reverse()) await link(r, null).catch(() => {});
        await steps.undo(created).catch(() => {});
        created = null;
        throw e;
      }
      return { id: created.id, name: created.name, rating: created.rating, review: created.review };
    },
    undo: async () => {
      if (!created) return;
      for (const r of linked.splice(0).reverse()) await link(r, null);
      await steps.undo(created);
      created = null;
    },
  };
}

/**
 * Runs several ✓ in order ("סמן את כל היום ✓"). Stops at the first failure; the returned undo
 * reverts the ones that succeeded, last first.
 */
export async function runAll(list: readonly CloseSteps[]): Promise<{ done: number; error: unknown; undo: () => Promise<void> }> {
  const done: CloseSteps[] = [];
  let error: unknown = null;
  for (const s of list) {
    try {
      await s.write();
      done.push(s);
    } catch (e) {
      error = e;
      break;
    }
  }
  return {
    done: done.length,
    error,
    undo: async () => {
      for (const s of done.slice().reverse()) await s.undo();
    },
  };
}
