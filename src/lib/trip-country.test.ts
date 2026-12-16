// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { tripCountryCode } from "./trip-country";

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
