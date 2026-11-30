// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { daysContainingRec, isTripActive, planDayPicker, splitDaysByToday } from "./day-picker";

const KM_LAT = 180 / (Math.PI * 6371);
const BASE = { lat: 35.0, lng: 135.75 };
const at = (km: number) => ({ latitude: BASE.lat + km * KM_LAT, longitude: BASE.lng });

const days = [
  { id: "d1", day_number: 1, date: "2026-12-01" },
  { id: "d2", day_number: 2, date: "2026-12-02" },
  { id: "d3", day_number: 3, date: "2026-12-03" },
  { id: "d4", day_number: 4, date: "2026-12-04" },
];
let n = 0;
const entry = (day_id: string, km: number | null, linked: string | null = null) => ({
  id: `e${++n}`, day_id, title: `stop-${day_id}`, linked_recommendation_id: linked,
  display_order: n, created_at: null,
  ...(km == null ? { latitude: null, longitude: null } : at(km)),
});

describe("trip activity and day split", () => {
  test("active only between first and last day inclusive", () => {
    expect(isTripActive(days, "2026-11-30")).toBe(false);
    expect(isTripActive(days, "2026-12-01")).toBe(true);
    expect(isTripActive(days, "2026-12-04")).toBe(true);
    expect(isTripActive(days, "2026-12-05")).toBe(false);
    expect(isTripActive([], "2026-12-01")).toBe(false);
  });
  test("active trip: past days split out, today stays in the main list", () => {
    const s = splitDaysByToday(days, "2026-12-03");
    expect(s.mainDays.map((d) => d.id)).toEqual(["d3", "d4"]);
    expect(s.pastDays.map((d) => d.id)).toEqual(["d1", "d2"]);
  });
  test("before or after the trip: every day in the main list", () => {
    for (const today of ["2026-11-01", "2027-01-01"]) {
      const s = splitDaysByToday(days, today);
      expect(s.mainDays).toEqual(days);
      expect(s.pastDays).toEqual([]);
    }
  });
});

describe("planDayPicker", () => {
  const rec = { lat: BASE.lat, lng: BASE.lng };
  test("suggestion never picks a past day even when it is the closest", () => {
    const byDay = { d1: [entry("d1", 0.1)], d2: [], d3: [entry("d3", 2)], d4: [entry("d4", 1)] };
    const p = planDayPicker(rec, "r1", days, byDay, "2026-12-03");
    expect(p.suggestion?.dayId).toBe("d4");
    const before = planDayPicker(rec, "r1", days, byDay, "2026-11-30");
    expect(before.suggestion?.dayId).toBe("d1");
  });
  test("no suggestion when only past days are near", () => {
    const byDay = { d1: [entry("d1", 0.1)], d2: [], d3: [entry("d3", 20)], d4: [] };
    expect(planDayPicker(rec, "r1", days, byDay, "2026-12-03").suggestion).toBeNull();
  });
  test("days holding the rec (past ones too) are reported, sorted, and never suggested", () => {
    const byDay = { d1: [entry("d1", 5, "r1")], d2: [], d3: [entry("d3", 0.1)], d4: [entry("d4", 0.2, "r1"), entry("d4", 0.05)] };
    const p = planDayPicker(rec, "r1", days, byDay, "2026-12-02");
    expect(p.alreadyInDays.map((d) => d.id)).toEqual(["d1", "d4"]);
    expect([...p.alreadyInDayIds].sort()).toEqual(["d1", "d4"]);
    expect(p.suggestion?.dayId).toBe("d3");
  });
  test("other recs' links don't count", () => {
    expect([...daysContainingRec("r1", days, { d2: [entry("d2", 1, "r2")] })]).toEqual([]);
  });
  test("entries not loaded: split still applies, no suggestion or already info", () => {
    const p = planDayPicker(rec, "r1", days, null, "2026-12-02");
    expect(p.mainDays.map((d) => d.id)).toEqual(["d2", "d3", "d4"]);
    expect(p.suggestion).toBeNull();
    expect(p.alreadyInDays).toEqual([]);
  });
  test("rec without a location: already info but no suggestion", () => {
    const p = planDayPicker(null, "r1", days, { d3: [entry("d3", 0, "r1")] }, "2026-12-01");
    expect(p.alreadyInDays.map((d) => d.id)).toEqual(["d3"]);
    expect(p.suggestion).toBeNull();
  });
});
