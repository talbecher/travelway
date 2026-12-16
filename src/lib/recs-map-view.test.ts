// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { DEFAULT_CENTER, USER_ZOOM, chooseRecsMapView, cityMatches, todayCityLabel, viewKey } from "./recs-map-view";

const tokyo = { lat: 35.68, lng: 139.76, city: "Tokyo" };
const tokyo2 = { lat: 35.66, lng: 139.70, city: " tokyo " };
const kyoto = { lat: 35.01, lng: 135.77, city: "Kyoto" };
const user = { lat: 35.0, lng: 135.0 };

describe("chooseRecsMapView", () => {
  test("user position wins: centered at zoom 15, regardless of today's city or pins", () => {
    expect(chooseRecsMapView({ pins: [tokyo, kyoto], userPos: user, todayCity: "Tokyo" }))
      .toEqual({ kind: "user", center: user, zoom: USER_ZOOM });
    expect(USER_ZOOM).toBe(15);
    expect(chooseRecsMapView({ pins: [], userPos: user, todayCity: null }).kind).toBe("user");
  });
  test("no position: focus on today's city recommendations only", () => {
    const v = chooseRecsMapView({ pins: [tokyo, kyoto, tokyo2], userPos: null, todayCity: "Tokyo" });
    expect(v).toEqual({ kind: "city", city: "Tokyo", points: [{ lat: 35.68, lng: 139.76 }, { lat: 35.66, lng: 139.70 }] });
  });
  test("no position and no pins in today's city: previous fit-all behavior", () => {
    expect(chooseRecsMapView({ pins: [kyoto], userPos: null, todayCity: "Osaka" }))
      .toEqual({ kind: "fit", points: [{ lat: 35.01, lng: 135.77 }] });
  });
  test("no position and no active trip: fit all", () => {
    expect(chooseRecsMapView({ pins: [tokyo, kyoto], userPos: null, todayCity: null }).kind).toBe("fit");
  });
  test("no pins, no position, no known country: the world, not Tokyo", () => {
    expect(chooseRecsMapView({ pins: [], userPos: null, todayCity: "Tokyo" })).toEqual({ kind: "default", center: DEFAULT_CENTER, zoom: 3 });
    expect(DEFAULT_CENTER.lng).not.toBeCloseTo(139.65, 0);
  });
  test("no pins, no position: the trip country's view", () => {
    const italy = { center: { lat: 42.8, lng: 12.6 }, zoom: 5 };
    expect(chooseRecsMapView({ pins: [], userPos: null, todayCity: null, fallback: italy })).toEqual({ kind: "default", ...italy });
    expect(chooseRecsMapView({ pins: [kyoto], userPos: null, todayCity: null, fallback: italy }).kind).toBe("fit");
  });
  test("near mode fits the chosen radius around the user", () => {
    expect(chooseRecsMapView({ pins: [tokyo], userPos: user, todayCity: "Tokyo", mode: "radius", radiusM: 3000 }))
      .toEqual({ kind: "radius", center: user, radiusM: 3000 });
  });
  test("near mode without a position falls back like the regular map", () => {
    expect(chooseRecsMapView({ pins: [tokyo], userPos: null, todayCity: "Tokyo", mode: "radius", radiusM: 500 }).kind).toBe("city");
  });
});

describe("viewKey", () => {
  test("user view key ignores position updates (no jump back)", () => {
    const a = chooseRecsMapView({ pins: [], userPos: user, todayCity: null });
    const b = chooseRecsMapView({ pins: [], userPos: { lat: 35.001, lng: 135.001 }, todayCity: null });
    expect(viewKey(a)).toBe(viewKey(b));
  });
  test("radius key changes with the radius", () => {
    const a = chooseRecsMapView({ pins: [], userPos: user, todayCity: null, mode: "radius", radiusM: 500 });
    const b = chooseRecsMapView({ pins: [], userPos: user, todayCity: null, mode: "radius", radiusM: 1000 });
    expect(viewKey(a)).not.toBe(viewKey(b));
  });
});

describe("city helpers", () => {
  test("today's city only when a day has today's date", () => {
    const days = [{ date: "2026-12-01", city_label: "Tokyo" }, { date: "2026-12-02", city_label: " " }];
    expect(todayCityLabel(days, "2026-12-01")).toBe("Tokyo");
    expect(todayCityLabel(days, "2026-12-02")).toBeNull();
    expect(todayCityLabel(days, "2026-11-30")).toBeNull();
  });
  test("city match is case/space-insensitive and accepts parts of a travel-day label", () => {
    expect(cityMatches(" TOKYO", "Tokyo")).toBe(true);
    expect(cityMatches("Kyoto", "Tokyo → Kyoto")).toBe(true);
    expect(cityMatches("Nara", "Osaka / Nara")).toBe(true);
    expect(cityMatches("Kyo", "Kyoto")).toBe(false);
    expect(cityMatches(null, "Kyoto")).toBe(false);
    expect(cityMatches("Kyoto", null)).toBe(false);
  });
});
