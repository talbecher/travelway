// @ts-nocheck -- run with `bun test`
import { beforeEach, describe, expect, test } from "bun:test";
import {
  WIZARD_DEFAULTS, WIZARD_DRAFT_KEY, WIZARD_DRAFT_TTL_MS, clearWizardDraft, firstInvalidStep, loadWizardDraft,
  parseWizardDraft, restoredStep, saveWizardDraft, stepError, toCreateInput, wizardDraftToRestore,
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

describe("screen 4 and restore after creation", () => {
  test("lodging is optional: no mode passes", () => {
    expect(stepError(4, { ...filled, lodgingMode: "" })).toBe(null);
    expect(stepError(4, { ...filled, lodgingMode: "hotels", hotels: [] })).toBe(null);
  });
  test("bad lodging blocks 'הבא'", () => {
    expect(stepError(4, { ...filled, lodgingMode: "cities", cities: [{ city: "", nights: 2 }] })).toBe("חסר שם לעיר");
  });
  test("before creation: at most screen 4, back to the first problem", () => {
    expect(restoredStep({ ...filled, step: 6 })).toBe(4);
    expect(restoredStep({ ...filled, step: 4, currency: "" })).toBe(2);
  });
  test("after creation: screens 5–6 only, never the create screen again", () => {
    expect(restoredStep({ ...filled, step: 2, createdTripId: "t1" })).toBe(5);
    expect(restoredStep({ ...filled, step: 6, createdTripId: "t1" })).toBe(6);
  });
  test("hotels survive the draft without their place photo", () => {
    const s = memStorage();
    const hotel = { key: "k", name: "Hotel", city: "טוקיו", checkin: "2027-03-30", checkout: "2027-04-02", address: "", mapsUrl: "", lat: 35.6, lng: 139.7, photoUrl: "https://photo" };
    saveWizardDraft({ ...filled, lodgingMode: "hotels", hotels: [hotel], userId: "u1", savedAt: 1 }, s);
    clearWizardDraft(memStorage());
    const back = loadWizardDraft(s);
    expect(back.hotels[0]).toEqual({ ...hotel, photoUrl: undefined });
    expect("photoUrl" in back.hotels[0]).toBe(false);
    expect(s.m.get("trip-wizard-draft")).not.toContain("https://photo");
  });
  test("an older draft without the new fields still restores", () => {
    const old = { ...filled, userId: "u1", savedAt: 1 };
    delete old.lodgingMode; delete old.hotels; delete old.cities; delete old.createdTripId;
    expect(parseWizardDraft(old)).toMatchObject({ lodgingMode: "", hotels: [], cities: [], createdTripId: "" });
  });
});
