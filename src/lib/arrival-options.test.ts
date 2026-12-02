// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { arrivalLeg, arrivalLinks, arrivalOrigins, CURRENT_LOCATION_QUERY, MY_LOCATION_ID, shortLabel } from "./arrival-options";

const P = (lat: number, lng: number) => ({ lat, lng });
const target = P(35.0, 135.0);
const stops = [
  { id: "a", title: "Breakfast at a very long named café near the station", time_of_day: "08:00", point: P(35.01, 135.01) },
  { id: "t", title: "Target", time_of_day: "10:00", point: target },
  { id: "n", title: "No point", time_of_day: null, point: null },
  { id: "same", title: "Same spot", time_of_day: null, point: P(35.0, 135.0) },
  { id: "b", title: "Lunch", time_of_day: "13:00", point: P(35.02, 135.02) },
];

describe("arrivalOrigins", () => {
  test("me first, then located stops in day order, then the night hotel", () => {
    const o = arrivalOrigins({ targetId: "t", targetPoint: target, stops, hotel: { id: "h", name: "Hotel Kyoto", point: P(35.05, 135.05) } });
    expect(o.map((x) => x.id)).toEqual([MY_LOCATION_ID, "a", "b", "hotel:h"]);
    expect(o[0].kind).toBe("me");
    expect(o[0].point).toBeNull();
    expect(o[1].time).toBe("08:00");
    expect(o[1].label.endsWith("…")).toBe(true);
    expect(o[1].name).toBe(stops[0].title);
  });

  test("me carries the position fix when there is one", () => {
    const o = arrivalOrigins({ targetId: "t", targetPoint: target, stops: [], myPoint: P(1, 2) });
    expect(o).toEqual([{ id: "me", kind: "me", name: "המיקום שלי", label: "המיקום שלי", point: P(1, 2) }]);
  });

  test("hotel skipped when missing a point, at the target, or already a listed stop", () => {
    const base = { targetId: "t", targetPoint: target, stops };
    expect(arrivalOrigins({ ...base, hotel: { id: "h", name: "H", point: null } }).some((x) => x.kind === "hotel")).toBe(false);
    expect(arrivalOrigins({ ...base, hotel: { id: "h", name: "H", point: target } }).some((x) => x.kind === "hotel")).toBe(false);
    expect(arrivalOrigins({ ...base, hotel: { id: "h", name: "H", point: P(35.02, 135.02) } }).some((x) => x.kind === "hotel")).toBe(false);
    expect(arrivalOrigins({ ...base, hotel: null }).some((x) => x.kind === "hotel")).toBe(false);
  });
});

describe("arrivalLeg", () => {
  const me = { id: "me", kind: "me", name: "המיקום שלי", label: "המיקום שלי", point: null };
  const t = { id: "t", kind: "stop", name: "Target", label: "Target", point: target };
  test("default: origin → target", () => expect(arrivalLeg(me, t, false)).toEqual({ from: me, to: t }));
  test("⇄ swaps: target → origin", () => expect(arrivalLeg(me, t, true)).toEqual({ from: t, to: me }));
});

describe("arrivalLinks", () => {
  const a = { id: "a", kind: "stop", name: "Kinkaku-ji", label: "Kinkaku-ji", point: P(35.0394, 135.7292) };
  const b = { id: "b", kind: "stop", name: "Ginkaku-ji", label: "Ginkaku-ji", point: P(35.0270, 135.7982) };

  test("two located points: Google walk/transit by coordinates, Rome2Rio by name, distance", () => {
    const l = arrivalLinks(a, b);
    const w = new URL(l.walking);
    expect(w.searchParams.get("origin")).toBe("35.0394,135.7292");
    expect(w.searchParams.get("destination")).toBe("35.027,135.7982");
    expect(w.searchParams.get("travelmode")).toBe("walking");
    expect(new URL(l.transit).searchParams.get("travelmode")).toBe("transit");
    expect(l.rome2rio).toBe("https://www.rome2rio.com/map/Kinkaku-ji/Ginkaku-ji");
    expect(l.navitime).toBeNull();
    expect(l.km).toBeGreaterThan(6);
    expect(l.km).toBeLessThan(7);
    expect(l.usesCurrentLocation).toBe(false);
  });

  test("Japan adds Navitime", () => {
    const n = new URL(arrivalLinks(a, b, { isJapan: true }).navitime);
    expect(n.searchParams.get("start")).toBe("35.0394,135.7292");
    expect(n.searchParams.get("goal_name")).toBe("Ginkaku-ji");
  });

  test("me without a fix → Google 'Current Location', no coordinate-only services", () => {
    const me = { id: "me", kind: "me", name: "המיקום שלי", label: "המיקום שלי", point: null };
    const l = arrivalLinks(me, b, { isJapan: true });
    expect(new URL(l.walking).searchParams.get("origin")).toBe(CURRENT_LOCATION_QUERY);
    expect(l.rome2rio).toBeNull();
    expect(l.navitime).toBeNull();
    expect(l.km).toBeNull();
    expect(l.usesCurrentLocation).toBe(true);
    // Reversed: the current location becomes the destination.
    expect(new URL(arrivalLinks(b, me).transit).searchParams.get("destination")).toBe(CURRENT_LOCATION_QUERY);
  });

  test("me with a fix: coordinates, and Rome2Rio by coordinates (no Hebrew label sent)", () => {
    const me = { id: "me", kind: "me", name: "המיקום שלי", label: "המיקום שלי", point: P(35.01, 135.76) };
    const l = arrivalLinks(me, b, { isJapan: true });
    expect(new URL(l.walking).searchParams.get("origin")).toBe("35.01,135.76");
    expect(l.rome2rio).toBe("https://www.rome2rio.com/map/35.01,135.76/35.027,135.7982");
    expect(new URL(l.navitime).searchParams.has("start_name")).toBe(false);
    expect(l.usesCurrentLocation).toBe(false);
  });
});

describe("shortLabel", () => {
  test("keeps short text, trims long with an ellipsis", () => {
    expect(shortLabel("  Lunch  ")).toBe("Lunch");
    expect(shortLabel("abcdefghij", 5)).toBe("abcd…");
  });
});
