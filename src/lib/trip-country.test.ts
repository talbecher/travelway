// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { isJapanTrip, tripCountryCode } from "./trip-country";

describe("tripCountryCode", () => {
  test("Japan in every stored spelling, regardless of case and surrounding spaces", () => {
    for (const v of ["japan", "Japan", "JAPAN", " יפן ", "יפן", "JP", "jp", "  Jp  ", " יפן "]) {
      expect(tripCountryCode(v)).toBe("JP");
    }
  });
  test("existing values: Israel and Italy", () => {
    expect(tripCountryCode("ישראל")).toBe("IL");
    expect(tripCountryCode(" Israel ")).toBe("IL");
    expect(tripCountryCode("איטליה")).toBe("IT");
    expect(tripCountryCode("italy")).toBe("IT");
  });
  test("aliases and several destinations", () => {
    expect(tripCountryCode('ארה"ב')).toBe("US");
    expect(tripCountryCode(" USA ")).toBe("US");
    expect(tripCountryCode("יפן, קוריאה")).toBe("JP");
    expect(tripCountryCode("Japan / Korea")).toBe("JP");
  });
  test("unknown, empty or missing", () => {
    expect(tripCountryCode("ארץ לא ידועה")).toBeNull();
    expect(tripCountryCode("   ")).toBeNull();
    expect(tripCountryCode("")).toBeNull();
    expect(tripCountryCode(null)).toBeNull();
    expect(tripCountryCode(undefined)).toBeNull();
  });
});

describe("isJapanTrip", () => {
  test("Japan in every spelling", () => {
    for (const v of ["יפן", "japan", "Japan", " יפן ", "JP"]) expect(isJapanTrip(v)).toBe(true);
  });
  test("legacy city text still counts as Japan", () => {
    for (const v of ["Tokyo", "קיוטו", "Osaka - Nara"]) expect(isJapanTrip(v)).toBe(true);
  });
  test("other countries, unknown or empty are not Japan", () => {
    for (const v of ["ישראל", "איטליה", "italy", "תאילנד", "ארץ לא ידועה", "", null, undefined]) expect(isJapanTrip(v)).toBe(false);
  });
});
