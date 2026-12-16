// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import {
  FAST_TRAIN, LEGACY_FAST_TRAIN, TRANSPORT_TYPE_OPTIONS, TRANSPORT_TYPES, isTransportType,
  transportOptionsFor, transportTypeLabel,
} from "./transport-types";

describe("transport types", () => {
  test("new entries store 'רכבת מהירה'; 'שינקנסן' is never offered for a new choice", () => {
    expect(TRANSPORT_TYPES).toContain(FAST_TRAIN);
    expect(TRANSPORT_TYPES).not.toContain(LEGACY_FAST_TRAIN);
    expect(transportOptionsFor("רכבת").map((o) => o.value)).not.toContain(LEGACY_FAST_TRAIN);
    expect(transportOptionsFor("").map((o) => o.value)).not.toContain(LEGACY_FAST_TRAIN);
    expect(TRANSPORT_TYPE_OPTIONS.find((o) => o.value === FAST_TRAIN).label).toBe(FAST_TRAIN);
  });
  test("an entry stored as 'שינקנסן' is recognised and keeps its stored value", () => {
    expect(isTransportType(LEGACY_FAST_TRAIN)).toBe(true);
    const opts = transportOptionsFor(LEGACY_FAST_TRAIN);
    const fast = opts.filter((o) => o.label === FAST_TRAIN);
    expect(fast).toEqual([{ value: LEGACY_FAST_TRAIN, label: FAST_TRAIN }]); // one option, stored value kept
    expect(opts.length).toBe(TRANSPORT_TYPE_OPTIONS.length);
    expect(transportTypeLabel(LEGACY_FAST_TRAIN)).toBe(FAST_TRAIN);
  });
  test("once another kind is picked, the list is the plain one again", () => {
    expect(transportOptionsFor("מונית")).toBe(TRANSPORT_TYPE_OPTIONS);
  });
  test("every other kind keeps its value and label; unknown kinds show as stored and are not 'known'", () => {
    for (const k of ["רכבת", "אוטובוס", "מונית", "הליכה", "מטרו", FAST_TRAIN]) {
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
