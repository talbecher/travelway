/** Per-visit state for the "להוסיף הוצאה?" offer shown after "היינו כאן" (browser-only, never persisted). */
export type VisitExpenseOffer = {
  /** The offer was already shown for this visit. */
  offered: boolean;
  /** The visit mark was undone ("בטל"). */
  undone: boolean;
};

export function newVisitExpenseOffer(): VisitExpenseOffer {
  return { offered: false, undone: false };
}

/** Offer once per visit, only online (expenses are blocked offline), never after undo, and only for a named place. */
export function shouldOfferVisitExpense(
  visit: VisitExpenseOffer,
  ctx: { online: boolean; placeName: string | null | undefined },
): boolean {
  return ctx.online && !visit.undone && !visit.offered && !!ctx.placeName?.trim();
}
