// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { areaBias, daySearchArea, parseSearchArea } from "./search-area";

describe("daySearchArea", () => {
  test("rounded center of the stops, with a radius that covers them", () => {
    expect(daySearchArea([{ lat: 35.71483, lng: 139.79671 }, { lat: 35.65861, lng: 139.74541 }])).toEqual({ lat: 35.69, lng: 139.77, radiusM: 5000 });
    const wide = daySearchArea([{ lat: 35.7, lng: 139.7 }, { lat: 35.44, lng: 139.64 }]);
    expect(wide.radiusM).toBe(15000);
  });
  test("one stop is sent only as an approximate point", () => {
    expect(daySearchArea([{ lat: 35.71483, lng: 139.79671 }])).toEqual({ lat: 35.71, lng: 139.8, radiusM: 5000 });
  });
  test("no stops, or stops in cities far apart: no area", () => {
    expect(daySearchArea([])).toBeNull();
    expect(daySearchArea([{ lat: 35.7, lng: 139.77 }, { lat: 35.01, lng: 135.77 }])).toBeNull();
    expect(daySearchArea([{ lat: 0, lng: 179 }, { lat: 0, lng: -179 }])).toBeNull();
  });
});

describe("parseSearchArea", () => {
  test("missing is allowed; precise coordinates are rounded", () => {
    expect(parseSearchArea(undefined)).toBeNull();
    expect(parseSearchArea(null)).toBeNull();
    expect(parseSearchArea({ lat: 35.71483, lng: 139.79671, radiusM: 5000.4, extra: 1 })).toEqual({ lat: 35.71, lng: 139.8, radiusM: 5000 });
  });
  test("bad values are rejected", () => {
    const ok = { lat: 35, lng: 139, radiusM: 5000 };
    for (const bad of [{ lat: 91 }, { lat: -91 }, { lng: 181 }, { lat: "35" }, { lat: NaN }, { lng: Infinity }, { radiusM: 0 }, { radiusM: 50001 }, { radiusM: null }])
      expect(() => parseSearchArea({ ...ok, ...bad })).toThrow("invalid area");
    expect(() => parseSearchArea("x")).toThrow("invalid area");
    expect(() => parseSearchArea({})).toThrow("invalid area");
  });
});

describe("areaBias", () => {
  test("a bias circle, never a restriction; nothing without an area", () => {
    expect(areaBias({ lat: 35.7, lng: 139.8, radiusM: 5000 })).toEqual({ locationBias: { circle: { center: { latitude: 35.7, longitude: 139.8 }, radius: 5000 } } });
    expect(areaBias(null)).toEqual({});
  });
});
