/**
 * Trip creation wizard: the draft (memory + sessionStorage, survives a reload, like
 * quick-expense-draft) and the check that gates "הבא" on each screen. Pure; storage and the
 * clock are injected for tests. The draft holds only what the user typed or chose.
 */
import { COUNTRIES, isValidCurrency, type Country } from "@/lib/countries";
import { DEFAULT_PIN, tripDayCount, type FoodBudget, type TravelPace, type TripCreateInput } from "@/lib/trip-create";

export const WIZARD_STEPS = 6;
export const WIZARD_DRAFT_KEY = "trip-wizard-draft";
/** A draft older than this is dropped (the tab may stay open for days). */
export const WIZARD_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
export const NOTES_MAX = 200;

export type WizardValues = {
  step: number;
  countryCode: string;
  startDate: string;
  endDate: string;
  travelers: number;
  budget: number;
  currency: string;
  currencyTouched: boolean;
  title: string;
  titleTouched: boolean;
  travelPace: TravelPace;
  travelInterests: string[];
  foodBudget: FoodBudget;
  travelNotes: string;
};

export type WizardDraft = WizardValues & { userId: string; savedAt: number };

export const WIZARD_DEFAULTS: WizardValues = {
  step: 1, countryCode: "", startDate: "", endDate: "", travelers: 2, budget: 15000,
  currency: "", currencyTouched: false, title: "", titleTouched: false,
  travelPace: "balanced", travelInterests: [], foodBudget: "medium", travelNotes: "",
};

export const countryByCode = (code: string): Country | null => COUNTRIES.find((c) => c.code === code) ?? null;

/** The first problem on this screen, or null when "הבא" may continue. */
export function stepError(step: number, v: WizardValues): string | null {
  if (step === 1) {
    if (!countryByCode(v.countryCode)) return "בחרו מדינה מהרשימה";
    if (!v.startDate || !v.endDate) return "בחרו תאריך התחלה ותאריך סיום";
    if (tripDayCount(v.startDate, v.endDate) <= 0) return "תאריך הסיום לפני תאריך ההתחלה";
    return null;
  }
  if (step === 2) {
    if (!Number.isInteger(v.travelers) || v.travelers < 1 || v.travelers > 10) return "מספר המטיילים הוא בין 1 ל-10";
    if (!Number.isFinite(v.budget) || v.budget < 0) return "התקציב צריך להיות מספר חיובי";
    if (!isValidCurrency(v.currency)) return "בחרו מטבע יעד";
    if (!v.title.trim()) return "תנו לטיול שם";
    return null;
  }
  if (step === 3) return v.travelNotes.length > NOTES_MAX ? `עד ${NOTES_MAX} תווים בהערות` : null;
  return null;
}

/** The first screen (up to `step`) that still has a problem; used when a restored draft jumps ahead. */
export function firstInvalidStep(v: WizardValues, upTo: number): number | null {
  for (let s = 1; s < upTo; s++) if (stepError(s, v)) return s;
  return null;
}

export function toCreateInput(v: WizardValues): TripCreateInput {
  return {
    title: v.title, destination: countryByCode(v.countryCode)?.he ?? "", startDate: v.startDate, endDate: v.endDate,
    travelers: v.travelers, budget: v.budget, currency: v.currency, pin: DEFAULT_PIN,
    travelPace: v.travelPace, travelInterests: v.travelInterests, foodBudget: v.foodBudget, travelNotes: v.travelNotes,
  };
}

// ---------- draft ----------
type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
let memoryDraft: WizardDraft | null = null;

function sessionStore(): DraftStorage | null {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
}

const PACES: readonly string[] = ["relaxed", "balanced", "intensive"];
const FOODS: readonly string[] = ["budget", "medium", "splurge"];
const isStr = (x: unknown): x is string => typeof x === "string";
const isNum = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);

/** Anything malformed means no draft. */
export function parseWizardDraft(raw: unknown): WizardDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (![r.countryCode, r.startDate, r.endDate, r.currency, r.title, r.travelNotes, r.userId].every(isStr)) return null;
  if (![r.step, r.travelers, r.budget, r.savedAt].every(isNum)) return null;
  if (typeof r.currencyTouched !== "boolean" || typeof r.titleTouched !== "boolean") return null;
  if (!PACES.includes(r.travelPace as string) || !FOODS.includes(r.foodBudget as string)) return null;
  if (!Array.isArray(r.travelInterests) || !r.travelInterests.every(isStr)) return null;
  const step = Math.min(WIZARD_STEPS, Math.max(1, Math.trunc(r.step as number)));
  return {
    step, countryCode: r.countryCode as string, startDate: r.startDate as string, endDate: r.endDate as string,
    travelers: r.travelers as number, budget: r.budget as number, currency: r.currency as string,
    currencyTouched: r.currencyTouched, title: r.title as string, titleTouched: r.titleTouched,
    travelPace: r.travelPace as TravelPace, travelInterests: r.travelInterests as string[],
    foodBudget: r.foodBudget as FoodBudget, travelNotes: (r.travelNotes as string).slice(0, NOTES_MAX),
    userId: r.userId as string, savedAt: r.savedAt as number,
  };
}

export function loadWizardDraft(storage: DraftStorage | null = sessionStore()): WizardDraft | null {
  if (memoryDraft) return memoryDraft;
  if (!storage) return null;
  try {
    const raw = storage.getItem(WIZARD_DRAFT_KEY);
    return raw ? parseWizardDraft(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveWizardDraft(draft: WizardDraft, storage: DraftStorage | null = sessionStore()) {
  memoryDraft = draft;
  try {
    storage?.setItem(WIZARD_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* storage full or blocked: the memory copy still serves this page */
  }
}

export function clearWizardDraft(storage: DraftStorage | null = sessionStore()) {
  memoryDraft = null;
  try {
    storage?.removeItem(WIZARD_DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

/** The draft to restore: same user, not older than the TTL. */
export function wizardDraftToRestore(draft: WizardDraft | null, ctx: { userId: string; now: number }): WizardDraft | null {
  if (!draft || draft.userId !== ctx.userId) return null;
  const age = ctx.now - draft.savedAt;
  if (age < 0 || age > WIZARD_DRAFT_TTL_MS) return null;
  return draft;
}
