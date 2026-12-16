// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { TRANSPORT_TYPE_OPTIONS, TRANSPORT_TYPES, isTransportType, transportTypeLabel } from "./transport-types";

describe("transport types", () => {
  test("the stored value of the fast train stays 'שינקנסן'; only the label is generic", () => {
    expect(TRANSPORT_TYPES).toContain("שינקנסן");
    expect(transportTypeLabel("שינקנסן")).toBe("רכבת מהירה");
    expect(TRANSPORT_TYPE_OPTIONS.some((o) => o.label.includes("שינקנסן"))).toBe(false);
  });
  test("an entry already stored as 'שינקנסן' still selects its option (no extra option is added)", () => {
    expect(isTransportType("שינקנסן")).toBe(true);
  });
  test("every other stored kind keeps its value and label; unknown kinds show as stored", () => {
    for (const k of ["רכבת", "אוטובוס", "מונית", "הליכה", "מטרו"]) {
      expect(isTransportType(k)).toBe(true);
      expect(transportTypeLabel(k)).toBe(k);
    }
    expect(isTransportType("מעבורת")).toBe(false);
    expect(transportTypeLabel("מעבורת")).toBe("מעבורת");
  });
  test("option values are unique", () => {
    expect(new Set(TRANSPORT_TYPES).size).toBe(TRANSPORT_TYPES.length);
  });
});
