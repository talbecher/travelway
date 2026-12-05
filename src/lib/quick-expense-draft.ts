/**
 * Quick-expense draft (#47): the form's values are kept in memory and in sessionStorage on
 * every change, so a sheet closed by accident (or a reload) does not lose what was typed.
 * Pure helpers; storage and the clock are injected so they can be unit-tested.
 *
 * Only the user's own field values are kept: never Google place metadata or media.
 */

export const QUICK_EXPENSE_DRAFT_KEY = "quick-expense-draft";
/** A draft is offered again only within this window after its last change. */
export const DRAFT_TTL_MS = 10 * 60 * 1000;

export type DraftCurrency = "BASE" | "TARGET";

export type QuickExpenseDraftValues = {
  amount: string;
  currency: DraftCurrency;
  category: string;
  locationName: string;
  mapsUrl: string;
  linkedRecId: string | null;
  description: string;
  date: string;
};

export type QuickExpenseDraft = QuickExpenseDraftValues & { tripId: string; savedAt: number };

type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

let memoryDraft: QuickExpenseDraft | null = null;

function sessionStore(): DraftStorage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

const str = (v: unknown) => (typeof v === "string" ? v : null);

/** Parses a stored draft; anything malformed is treated as no draft. */
export function parseDraft(raw: unknown): QuickExpenseDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const fields = [r.amount, r.category, r.locationName, r.mapsUrl, r.description, r.date, r.tripId].map(str);
  if (fields.some((f) => f === null)) return null;
  if (r.currency !== "BASE" && r.currency !== "TARGET") return null;
  if (r.linkedRecId !== null && typeof r.linkedRecId !== "string") return null;
  if (typeof r.savedAt !== "number" || !Number.isFinite(r.savedAt)) return null;
  const [amount, category, locationName, mapsUrl, description, date, tripId] = fields as string[];
  return {
    amount, currency: r.currency, category, locationName, mapsUrl,
    linkedRecId: (r.linkedRecId as string | null) ?? null, description, date, tripId, savedAt: r.savedAt,
  };
}

/** True when the values hold something typed or chosen beyond the opening defaults. */
export function draftDiffers(values: QuickExpenseDraftValues, defaults: QuickExpenseDraftValues): boolean {
  return (Object.keys(defaults) as (keyof QuickExpenseDraftValues)[]).some((k) => {
    const a = values[k] ?? "";
    const b = defaults[k] ?? "";
    return typeof a === "string" && typeof b === "string" ? a.trim() !== b.trim() : a !== b;
  });
}

/** Memory first (same page), then sessionStorage (after a reload). */
export function loadDraft(storage: DraftStorage | null = sessionStore()): QuickExpenseDraft | null {
  if (memoryDraft) return memoryDraft;
  if (!storage) return null;
  try {
    const raw = storage.getItem(QUICK_EXPENSE_DRAFT_KEY);
    return raw ? parseDraft(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveDraft(draft: QuickExpenseDraft, storage: DraftStorage | null = sessionStore()) {
  memoryDraft = draft;
  try {
    storage?.setItem(QUICK_EXPENSE_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* storage full or blocked: the memory copy still serves this page */
  }
}

export function clearDraft(storage: DraftStorage | null = sessionStore()) {
  memoryDraft = null;
  try {
    storage?.removeItem(QUICK_EXPENSE_DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * The draft to restore when the sheet opens, or null: none when the form was opened with
 * values from outside ("היינו כאן" prefill), for another trip, or older than DRAFT_TTL_MS.
 */
export function draftToRestore(
  draft: QuickExpenseDraft | null,
  ctx: { tripId: string; hasPrefill: boolean; now: number },
): QuickExpenseDraft | null {
  if (!draft || ctx.hasPrefill) return null;
  if (draft.tripId !== ctx.tripId) return null;
  const age = ctx.now - draft.savedAt;
  if (age < 0 || age > DRAFT_TTL_MS) return null;
  return draft;
}

/** A restored currency choice, valid only while the trip still has a separate target currency. */
export function restoredCurrency(saved: DraftCurrency, sameCurrency: boolean): DraftCurrency {
  return saved === "TARGET" && sameCurrency ? "BASE" : saved;
}
