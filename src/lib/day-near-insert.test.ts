// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { NEAR_STOP_INSERT_KM, nearestStopForInsert } from "./day-near-insert";

// ~0.009° latitude ≈ 1 km.
const base = { lat: 35.0, lng: 135.75 };
const at = (dKm: number) => ({ lat: base.lat + dKm * 0.008993, lng: base.lng });
const s = (id: string, point, extra = {}) => ({ id, title: id.toUpperCase(), point, ...extra });

describe("nearestStopForInsert", () => {
  test("picks the nearest located stop", () => {
    const out = nearestStopForInsert([s("a", at(2)), s("b", at(0.5)), s("c", null)], base);
    expect(out?.id).toBe("b");
    expect(out?.title).toBe("B");
    expect(out?.km).toBeCloseTo(0.5, 1);
  });

  test("3 km rule: inclusive at the limit, nothing beyond", () => {
    expect(NEAR_STOP_INSERT_KM).toBe(3);
    expect(nearestStopForInsert([s("a", at(2.99))], base)?.id).toBe("a");
    expect(nearestStopForInsert([s("a", at(3.2)), s("b", at(10))], base)).toBeNull();
  });

  test("ties keep the earlier stop", () => {
    const p = at(1);
    expect(nearestStopForInsert([s("a", p), s("b", p)], base)?.id).toBe("a");
  });

  test("no rec point or no located stops → null", () => {
    expect(nearestStopForInsert([s("a", at(1))], null)).toBeNull();
    expect(nearestStopForInsert([s("a", null)], base)).toBeNull();
    expect(nearestStopForInsert([], base)).toBeNull();
  });

  test("ignores the stop that is this same recommendation", () => {
    const out = nearestStopForInsert(
      [s("self", base, { linked_recommendation_id: "r1" }), s("b", at(1))],
      base,
      { recId: "r1" },
    );
    expect(out?.id).toBe("b");
  });

  test("custom radius", () => {
    expect(nearestStopForInsert([s("a", at(1))], base, { maxKm: 0.5 })).toBeNull();
  });
});
