// @ts-ignore -- matches the existing dependency-free bun test suite.
import { beforeEach, describe, expect, it } from "bun:test";
import {
  DRAFT_TTL_MS,
  QUICK_EXPENSE_DRAFT_KEY,
  clearDraft,
  draftDiffers,
  draftToRestore,
  loadDraft,
  parseDraft,
  restoredCurrency,
  saveDraft,
  type QuickExpenseDraft,
  type QuickExpenseDraftValues,
} from "./quick-expense-draft";

function memoryStorage() {
  const m = new Map<string, string>();
  return {
    map: m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, String(v)),
    removeItem: (k: string) => void m.delete(k),
  };
}

const defaults: QuickExpenseDraftValues = {
  amount: "",
  currency: "TARGET",
  category: "food",
  locationName: "",
  mapsUrl: "",
  linkedRecId: null,
  description: "",
  date: "2026-12-05",
};

const NOW = 1_800_000_000_000;
const draft = (over: Partial<QuickExpenseDraft> = {}): QuickExpenseDraft => ({
  ...defaults,
  amount: "42.5",
  category: "shopping",
  locationName: "Don Quijote",
  linkedRecId: "rec-1",
  description: "מזכרות",
  tripId: "trip-1",
  savedAt: NOW - 60_000,
  ...over,
});

describe("draftToRestore", () => {
  const ctx = { tripId: "trip-1", hasPrefill: false, now: NOW };

  it("restores a draft of this trip within 10 minutes", () => {
    expect(draftToRestore(draft(), ctx)).toEqual(draft());
    expect(draftToRestore(draft({ savedAt: NOW - DRAFT_TTL_MS }), ctx)).not.toBeNull();
  });

  it("expires after 10 minutes", () => {
    expect(DRAFT_TTL_MS).toBe(10 * 60 * 1000);
    expect(draftToRestore(draft({ savedAt: NOW - DRAFT_TTL_MS - 1 }), ctx)).toBeNull();
  });

  it("ignores a draft from the future (clock change)", () => {
    expect(draftToRestore(draft({ savedAt: NOW + 5_000 }), ctx)).toBeNull();
  });

  it("is skipped when the form opened with values from outside (prefill)", () => {
    expect(draftToRestore(draft(), { ...ctx, hasPrefill: true })).toBeNull();
  });

  it("is skipped for another trip", () => {
    expect(draftToRestore(draft({ tripId: "trip-2" }), ctx)).toBeNull();
  });

  it("returns null without a draft", () => {
    expect(draftToRestore(null, ctx)).toBeNull();
  });
});

describe("draftDiffers", () => {
  it("is false for the opening defaults and whitespace-only text", () => {
    expect(draftDiffers(defaults, defaults)).toBe(false);
    expect(draftDiffers({ ...defaults, description: "   " }, defaults)).toBe(false);
  });

  it("is true for any typed or chosen value", () => {
    expect(draftDiffers({ ...defaults, amount: "3" }, defaults)).toBe(true);
    expect(draftDiffers({ ...defaults, category: "transport" }, defaults)).toBe(true);
    expect(draftDiffers({ ...defaults, linkedRecId: "rec-1" }, defaults)).toBe(true);
    expect(draftDiffers({ ...defaults, currency: "BASE" }, defaults)).toBe(true);
    expect(draftDiffers({ ...defaults, date: "2026-12-04" }, defaults)).toBe(true);
  });
});

describe("storage", () => {
  beforeEach(() => clearDraft(null));

  it("saves to sessionStorage and loads back after a reload (memory empty)", () => {
    const s = memoryStorage();
    saveDraft(draft(), s);
    expect(JSON.parse(s.map.get(QUICK_EXPENSE_DRAFT_KEY)!)).toEqual(draft());
    clearDraft(null); // memory only: simulates a reload
    expect(loadDraft(s)).toEqual(draft());
  });

  it("keeps the memory copy when storage throws", () => {
    const broken = {
      getItem: () => { throw new Error("blocked"); },
      setItem: () => { throw new Error("quota"); },
      removeItem: () => { throw new Error("blocked"); },
    };
    expect(() => saveDraft(draft(), broken)).not.toThrow();
    expect(loadDraft(broken)).toEqual(draft());
    expect(() => clearDraft(broken)).not.toThrow();
    expect(loadDraft(broken)).toBeNull();
  });

  it("clearing after a successful save removes both copies", () => {
    const s = memoryStorage();
    saveDraft(draft(), s);
    clearDraft(s);
    expect(s.map.has(QUICK_EXPENSE_DRAFT_KEY)).toBe(false);
    expect(loadDraft(s)).toBeNull();
    expect(draftToRestore(loadDraft(s), { tripId: "trip-1", hasPrefill: false, now: NOW })).toBeNull();
  });

  it("treats malformed stored JSON as no draft", () => {
    const s = memoryStorage();
    s.setItem(QUICK_EXPENSE_DRAFT_KEY, "{not json");
    expect(loadDraft(s)).toBeNull();
    s.setItem(QUICK_EXPENSE_DRAFT_KEY, JSON.stringify({ ...draft(), currency: "EUR" }));
    expect(loadDraft(s)).toBeNull();
  });
});

describe("parseDraft / restoredCurrency", () => {
  it("rejects missing fields and bad types", () => {
    expect(parseDraft(null)).toBeNull();
    expect(parseDraft({ ...draft(), amount: 5 })).toBeNull();
    expect(parseDraft({ ...draft(), savedAt: "now" })).toBeNull();
    expect(parseDraft({ ...draft(), linkedRecId: 7 })).toBeNull();
    expect(parseDraft(draft({ linkedRecId: null }))).toEqual(draft({ linkedRecId: null }));
  });

  it("falls back to the base currency when the trip has a single currency now", () => {
    expect(restoredCurrency("TARGET", true)).toBe("BASE");
    expect(restoredCurrency("TARGET", false)).toBe("TARGET");
    expect(restoredCurrency("BASE", false)).toBe("BASE");
  });
});
