// @ts-nocheck -- run with `bun test`
import { beforeEach, describe, expect, test } from "bun:test";
import {
  WIZARD_DEFAULTS, WIZARD_DRAFT_KEY, WIZARD_DRAFT_TTL_MS, clearWizardDraft, firstInvalidStep, loadWizardDraft,
  parseWizardDraft, saveWizardDraft, stepError, toCreateInput, wizardDraftToRestore,
} from "./trip-wizard";

const filled = { ...WIZARD_DEFAULTS, countryCode: "JP", startDate: "2027-03-30", endDate: "2027-04-05", currency: "JPY", title: "יפן 2027" };

function memStorage() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), m };
}

describe("stepError", () => {
  test("screen 1: country from the list, both dates, end not before start", () => {
    expect(stepError(1, { ...filled, countryCode: "" })).toBe("בחרו מדינה מהרשימה");
    expect(stepError(1, { ...filled, countryCode: "ZZ" })).toBe("בחרו מדינה מהרשימה");
    expect(stepError(1, { ...filled, endDate: "" })).toContain("תאריך");
    expect(stepError(1, { ...filled, endDate: "2027-03-01" })).toBe("תאריך הסיום לפני תאריך ההתחלה");
    expect(stepError(1, { ...filled, endDate: filled.startDate })).toBe(null);
  });
  test("screen 2: travelers, budget, currency, title", () => {
    expect(stepError(2, { ...filled, travelers: 0 })).toContain("1");
    expect(stepError(2, { ...filled, budget: -5 })).toContain("תקציב");
    expect(stepError(2, { ...filled, budget: NaN })).toContain("תקציב");
    expect(stepError(2, { ...filled, currency: "" })).toBe("בחרו מטבע יעד");
    expect(stepError(2, { ...filled, title: "  " })).toBe("תנו לטיול שם");
    expect(stepError(2, filled)).toBe(null);
  });
  test("screen 3 is optional", () => {
    expect(stepError(3, WIZARD_DEFAULTS)).toBe(null);
    expect(stepError(3, { ...WIZARD_DEFAULTS, travelNotes: "x".repeat(201) })).toContain("200");
  });
  test("a restored draft goes back to the first screen with a problem", () => {
    expect(firstInvalidStep({ ...filled, currency: "" }, 3)).toBe(2);
    expect(firstInvalidStep({ ...filled, countryCode: "" }, 3)).toBe(1);
    expect(firstInvalidStep(filled, 3)).toBe(null);
  });
});

describe("toCreateInput", () => {
  test("destination is the country's Hebrew name; defaults for the skipped screen", () => {
    expect(toCreateInput(filled)).toMatchObject({
      destination: "יפן", title: "יפן 2027", currency: "JPY", travelPace: "balanced", travelInterests: [], foodBudget: "medium", travelNotes: "",
    });
  });
});

describe("draft", () => {
  beforeEach(() => clearWizardDraft(memStorage()));
  test("saved and read back after a reload (memory gone, storage kept)", () => {
    const s = memStorage();
    const d = { ...filled, step: 2, userId: "u1", savedAt: 1000 };
    saveWizardDraft(d, s);
    expect(JSON.parse(s.m.get(WIZARD_DRAFT_KEY)).countryCode).toBe("JP");
    clearWizardDraft(memStorage()); // drops the memory copy only
    expect(loadWizardDraft(s)).toEqual(d);
  });
  test("malformed drafts are ignored", () => {
    expect(parseWizardDraft(null)).toBe(null);
    expect(parseWizardDraft({ ...filled, userId: "u1", savedAt: 1, travelPace: "fast" })).toBe(null);
    expect(parseWizardDraft({ ...filled, userId: "u1", savedAt: 1, travelInterests: [1] })).toBe(null);
    const s = memStorage();
    s.setItem(WIZARD_DRAFT_KEY, "{not json");
    expect(loadWizardDraft(s)).toBe(null);
  });
  test("step is clamped to 1..6", () => {
    expect(parseWizardDraft({ ...filled, step: 99, userId: "u", savedAt: 1 }).step).toBe(6);
    expect(parseWizardDraft({ ...filled, step: -3, userId: "u", savedAt: 1 }).step).toBe(1);
  });
  test("restored only for the same user and within the TTL", () => {
    const d = { ...filled, userId: "u1", savedAt: 1_000 };
    expect(wizardDraftToRestore(d, { userId: "u1", now: 2_000 })).toBe(d);
    expect(wizardDraftToRestore(d, { userId: "u2", now: 2_000 })).toBe(null);
    expect(wizardDraftToRestore(d, { userId: "u1", now: 1_000 + WIZARD_DRAFT_TTL_MS + 1 })).toBe(null);
  });
});
