// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { isNavigable, missingLocation, requiresLocation, splitNavigable } from "./stop-kind";

describe("isNavigable", () => {
  test("own coordinates", () => {
    expect(isNavigable({ latitude: 35.6, longitude: 139.7 })).toBe(true);
    expect(isNavigable({ latitude: "35.6", longitude: "139.7" })).toBe(true);
  });
  test("a saved Maps link without coordinates", () => {
    expect(isNavigable({ google_maps_url: "https://maps.app.goo.gl/abc" })).toBe(true);
  });
  test("linked recommendation / hotel location (read-time)", () => {
    expect(isNavigable({ linked_location: { latitude: 35.6, longitude: 139.7 } })).toBe(true);
    expect(isNavigable({ recommendations: { latitude: 35.6, longitude: 139.7 } })).toBe(true);
  });
  test("nothing, blanks and the 0,0 sentinel are not navigable", () => {
    expect(isNavigable({})).toBe(false);
    expect(isNavigable({ latitude: null, longitude: null, google_maps_url: "  " })).toBe(false);
    expect(isNavigable({ latitude: 0, longitude: 0 })).toBe(false);
  });
  test("a place name alone is not navigable", () => {
    expect(isNavigable({ location_name: "Shinjuku" })).toBe(false);
  });
});

describe("requiresLocation", () => {
  test("places need one; notes, transport and flights do not", () => {
    for (const t of ["attraction", "food", "hotel_checkin", "shopping"]) expect(requiresLocation(t)).toBe(true);
    for (const t of ["note", "transport", "flight", "other"]) expect(requiresLocation(t)).toBe(false);
  });
});

describe("splitNavigable", () => {
  test("keeps order in both groups", () => {
    const a = { id: "a", latitude: 1, longitude: 2 };
    const n = { id: "n" };
    const b = { id: "b", google_maps_url: "https://maps.app.goo.gl/x" };
    const m = { id: "m" };
    const out = splitNavigable([n, a, m, b]);
    expect(out.stops.map((s) => s.id)).toEqual(["a", "b"]);
    expect(out.asides.map((s) => s.id)).toEqual(["n", "m"]);
  });
});

describe("missingLocation", () => {
  test("a place type without a location is missing one", () => {
    for (const entry_type of ["attraction", "food", "hotel_checkin"]) {
      expect(missingLocation({ entry_type })).toBe(true);
      expect(missingLocation({ entry_type, location_name: "Shinjuku" })).toBe(true);
    }
  });
  test("own point, saved link or linked location is not missing", () => {
    expect(missingLocation({ entry_type: "food", latitude: 1, longitude: 2 })).toBe(false);
    expect(missingLocation({ entry_type: "food", google_maps_url: "https://maps.app.goo.gl/x" })).toBe(false);
    expect(missingLocation({ entry_type: "hotel_checkin", linked_location: { latitude: 35.6, longitude: 139.7 } })).toBe(false);
  });
  test("notes, transport and flights are never flagged", () => {
    for (const entry_type of ["note", "transport", "flight"]) expect(missingLocation({ entry_type })).toBe(false);
  });
});
