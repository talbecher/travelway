// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { planDayInsertAfter, sortByTimeKeepingFixed, type DayOrderEntry } from "./day-insert-order";
import { insertAfterTime, stopMapRecs, suggestTimeAfter } from "./stop-map";

const e = (id: string, display_order: number, time_of_day: string | null = null): DayOrderEntry => ({
  id,
  entry_type: "attraction",
  time_of_day,
  display_order,
});

describe("planDayInsertAfter", () => {
  test("inserts right after the anchor and shifts only the rows after it", () => {
    const plan = planDayInsertAfter([e("a", 0), e("b", 1), e("c", 2), e("d", 3)], "b");
    expect(plan).toEqual({
      display_order: 2,
      updates: [
        { id: "c", display_order: 3 },
        { id: "d", display_order: 4 },
      ],
    });
  });

  test("after the last stop: no shifts", () => {
    expect(planDayInsertAfter([e("a", 0), e("b", 1)], "b")).toEqual({ display_order: 2, updates: [] });
  });

  test("after the first stop", () => {
    expect(planDayInsertAfter([e("a", 0), e("b", 1)], "a")).toEqual({
      display_order: 1,
      updates: [{ id: "b", display_order: 2 }],
    });
  });

  test("ignores times: a timed stop after the anchor still moves down, nothing jumps", () => {
    const plan = planDayInsertAfter([e("a", 0, "09:00"), e("b", 1, "12:00"), e("c", 2, "18:00")], "a");
    expect(plan?.display_order).toBe(1);
    expect(plan?.updates).toEqual([
      { id: "b", display_order: 2 },
      { id: "c", display_order: 3 },
    ]);
  });

  test("normalizes gaps and ties into contiguous positions", () => {
    const plan = planDayInsertAfter([e("a", 0), e("b", 5), e("c", 5), e("d", 9)], "b");
    expect(plan).toEqual({
      display_order: 2,
      updates: [
        { id: "b", display_order: 1 },
        { id: "c", display_order: 3 },
        { id: "d", display_order: 4 },
      ],
    });
  });

  test("unknown anchor (deleted meanwhile) → null", () => {
    expect(planDayInsertAfter([e("a", 0)], "zzz")).toBeNull();
    expect(planDayInsertAfter([], "a")).toBeNull();
  });

  test("an untimed insert stays right after the anchor when the day is sorted by time", () => {
    const existing = [e("a", 0, "09:00"), e("b", 1, "12:00"), e("c", 2, "18:00")];
    const plan = planDayInsertAfter(existing, "b")!;
    const after = [...existing];
    after.splice(plan.display_order, 0, e("new", plan.display_order, null));
    const sorted = sortByTimeKeepingFixed(after).map((x) => x.id);
    expect(sorted).toEqual(["a", "b", "new", "c"]);
  });
});

type R = { id: string; name: string; type: string; latitude: number | null; longitude: number | null; status: string };
const rec = (id: string, lat: number | null, lng: number | null, status = "wishlist", name = id): R => ({
  id,
  name,
  type: "food",
  latitude: lat,
  longitude: lng,
  status,
});

// ~0.0090° latitude ≈ 1 km.
const stop = { id: "s1", title: "Senso-ji", lat: 35.7148, lng: 139.7967 };

describe("stopMapRecs", () => {
  test("keeps recs within 1.5 km, nearest first, flags visited", () => {
    const recs = [
      rec("far", stop.lat + 0.02, stop.lng),
      rec("mid", stop.lat + 0.009, stop.lng, "visited"),
      rec("near", stop.lat + 0.001, stop.lng),
    ];
    const out = stopMapRecs(recs, { stop, dayRecIds: [] });
    expect(out.map((i) => i.rec.id)).toEqual(["near", "mid"]);
    expect(out.map((i) => i.visited)).toEqual([false, true]);
    expect(out[0].km).toBeGreaterThan(0);
    expect(out[0].km).toBeLessThan(0.2);
  });

  test("drops skipped, ones already in the day and unlocated ones", () => {
    const recs = [
      rec("skipped", stop.lat + 0.001, stop.lng, "skipped"),
      rec("inDay", stop.lat + 0.001, stop.lng),
      rec("noLoc", null, null),
      rec("ok", stop.lat, stop.lng + 0.001),
    ];
    const out = stopMapRecs(recs, { stop, dayRecIds: new Set(["inDay"]) });
    expect(out.map((i) => i.rec.id)).toEqual(["ok"]);
  });

  test("no stop location → nothing", () => {
    expect(stopMapRecs([rec("a", stop.lat, stop.lng)], { stop: null, dayRecIds: [] })).toEqual([]);
  });
});

describe("suggestTimeAfter", () => {
  test("adds an hour", () => {
    expect(suggestTimeAfter("10:30")).toBe("11:30");
    expect(suggestTimeAfter("9:05:00", 30)).toBe("09:35");
  });
  test("null without a valid time or past midnight", () => {
    expect(suggestTimeAfter(null)).toBeNull();
    expect(suggestTimeAfter("abc")).toBeNull();
    expect(suggestTimeAfter("23:30")).toBeNull();
  });
});

describe("insertAfterTime", () => {
  test("no choice → no time", () => {
    expect(insertAfterTime("10:00", "")).toEqual({ ok: true, time: null });
    expect(insertAfterTime(null, null)).toEqual({ ok: true, time: null });
  });
  test("a time at or after the stop is kept (normalized)", () => {
    expect(insertAfterTime("10:00", "10:00")).toEqual({ ok: true, time: "10:00" });
    expect(insertAfterTime("10:00:00", "11:15")).toEqual({ ok: true, time: "11:15" });
  });
  test("earlier than the stop, invalid, or the stop has no time → rejected", () => {
    expect(insertAfterTime("10:00", "09:59")).toEqual({ ok: false, reason: "before-stop" });
    expect(insertAfterTime("10:00", "25:00")).toEqual({ ok: false, reason: "invalid" });
    expect(insertAfterTime(null, "11:00")).toEqual({ ok: false, reason: "no-stop-time" });
  });
});
