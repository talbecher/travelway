// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import {
  buildNearbyChips,
  categoryAfterPick,
  coordsMapsUrl,
  nearbyCacheKey,
  nearbyTypeInfo,
  readNearbyCache,
  recTypeToExpenseCategory,
  writeNearbyCache,
  NEARBY_CACHE_TTL_MS,
} from "./nearby-expense";
import { parseLatLngFromMapsUrl } from "./coords";

// ~0.0009° latitude ≈ 100 m
const user = { lat: 35.0, lng: 135.0 };
const north = (m) => ({ lat: 35.0 + m / 111_195, lng: 135.0 });
const rec = (id, m, extra = {}) => {
  const p = north(m);
  return { id, name: `rec ${id}`, type: "food", latitude: p.lat, longitude: p.lng, google_maps_url: null, ...extra };
};
const g = (id, m, extra = {}) => {
  const p = north(m);
  return { id, name: `place ${id}`, latitude: p.lat, longitude: p.lng, primaryType: "restaurant", googleMapsUri: `https://maps.google.com/?cid=${id}`, shortAddress: null, ...extra };
};

describe("buildNearbyChips", () => {
  test("saved recs first (≤2, ≤300 m, nearest first), then Google by distance (≤6)", () => {
    const chips = buildNearbyChips({
      user,
      recs: [rec("far", 400), rec("b", 200), rec("a", 50), rec("c", 250), rec("nopin", 0, { latitude: null, longitude: null })],
      google: [9, 8, 7, 6, 5, 4, 3, 2].map((i) => g(`g${i}`, i * 30)),
    });
    expect(chips.map((c) => c.key)).toEqual(["rec:a", "rec:b", "g:g2", "g:g3", "g:g4", "g:g5", "g:g6", "g:g7"]);
    expect(chips[0].kind).toBe("saved");
    expect(chips[0].distanceM).toBe(50);
  });

  test("Google duplicate of a shown saved rec is dropped by place id", () => {
    const chips = buildNearbyChips({
      user,
      recs: [rec("a", 100, { provider: "google", provider_place_id: "PID" })],
      google: [g("PID", 100), g("other", 120)],
    });
    expect(chips.map((c) => c.key)).toEqual(["rec:a", "g:other"]);
  });

  test("Google duplicate by same name under 50 m is dropped; same name farther is kept", () => {
    const chips = buildNearbyChips({
      user,
      recs: [rec("a", 100, { name: "Ichiran  Ramen" })],
      google: [g("near", 130, { name: "ichiran ramen" }), g("far", 200, { name: "Ichiran Ramen" })],
    });
    expect(chips.map((c) => c.key)).toEqual(["rec:a", "g:far"]);
  });

  test("Google places beyond radius, without name or coords, or repeated, are skipped", () => {
    const chips = buildNearbyChips({
      user,
      recs: [],
      google: [g("x", 350), g("y", 10, { name: "  " }), g("z", 10, { latitude: NaN }), g("w", 20), g("w", 20)],
    });
    expect(chips.map((c) => c.key)).toEqual(["g:w"]);
  });

  test("maps link: rec link, else Google uri, else coordinates link", () => {
    const chips = buildNearbyChips({
      user,
      recs: [rec("a", 10, { google_maps_url: "https://maps.app.goo.gl/abc" }), rec("b", 20)],
      google: [g("c", 30, { googleMapsUri: null }), g("d", 40)],
    });
    expect(chips[0].mapsUrl).toBe("https://maps.app.goo.gl/abc");
    expect(parseLatLngFromMapsUrl(chips[1].mapsUrl)).not.toBeNull();
    expect(parseLatLngFromMapsUrl(chips[2].mapsUrl)).not.toBeNull();
    expect(chips[3].mapsUrl).toBe("https://maps.google.com/?cid=d");
  });

  test("Google chips carry the short type label and category", () => {
    const chips = buildNearbyChips({
      user,
      recs: [],
      google: [g("a", 10, { primaryType: "coffee_shop" }), g("b", 20, { primaryType: "clothing_store" }), g("c", 30, { primaryType: "parking" })],
    });
    expect(chips.map((c) => [c.typeLabel, c.category])).toEqual([["קפה", "food"], ["חנות", "shopping"], [null, null]]);
  });
});

describe("nearbyTypeInfo", () => {
  test.each([
    ["restaurant", "מסעדה", "food"],
    ["ramen_restaurant", "מסעדה", "food"],
    ["bar", "מסעדה", "food"],
    ["cafe", "קפה", "food"],
    ["bakery", "קפה", "food"],
    ["coffee_shop", "קפה", "food"],
    ["convenience_store", "חנות", "shopping"],
    ["food_store", "חנות", "shopping"],
    ["shopping_mall", "חנות", "shopping"],
    ["tourist_attraction", "אטרקציה", "attraction"],
    ["buddhist_temple", "אטרקציה", "attraction"],
    ["museum", "אטרקציה", "attraction"],
    ["park", "אטרקציה", "attraction"],
    ["parking", null, null],
    ["train_station", null, null],
    ["hotel", null, null],
    [null, null, null],
  ])("%s → %s", (t, label, category) => {
    expect(nearbyTypeInfo(t)).toEqual({ label, category });
  });
});

describe("category", () => {
  test("pick sets category only when the user has not chosen one", () => {
    expect(categoryAfterPick("food", false, "shopping")).toBe("shopping");
    expect(categoryAfterPick("food", true, "shopping")).toBe("food");
    expect(categoryAfterPick("other", false, null)).toBe("other");
  });
  test("rec type → expense category", () => {
    expect(recTypeToExpenseCategory("food")).toBe("food");
    expect(recTypeToExpenseCategory("attraction")).toBe("attraction");
    expect(recTypeToExpenseCategory("hotel")).toBe("accommodation");
    expect(recTypeToExpenseCategory("shopping")).toBeNull();
  });
});

describe("cache", () => {
  test("rounded to ~100 m and expires after 10 minutes", () => {
    const cache = new Map();
    const places = [g("a", 10)];
    writeNearbyCache(cache, { lat: 35.00012, lng: 135.00041 }, places, 1000);
    expect(nearbyCacheKey({ lat: 35.00012, lng: 135.00041 })).toBe(nearbyCacheKey({ lat: 35.0003, lng: 135.0002 }));
    expect(readNearbyCache(cache, { lat: 35.0003, lng: 135.0002 }, 1000 + NEARBY_CACHE_TTL_MS - 1)).toBe(places);
    expect(readNearbyCache(cache, { lat: 35.002, lng: 135.0 }, 2000)).toBeNull();
    expect(readNearbyCache(cache, { lat: 35.0003, lng: 135.0002 }, 1000 + NEARBY_CACHE_TTL_MS)).toBeNull();
    expect(cache.size).toBe(0);
  });
  test("coordinate link round-trips through the maps parser", () => {
    expect(parseLatLngFromMapsUrl(coordsMapsUrl({ lat: 35.6812362, lng: 139.7671248 }))).toEqual({ lat: 35.681236, lng: 139.767125 });
  });
});
