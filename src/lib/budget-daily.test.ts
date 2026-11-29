// @ts-nocheck -- run with `bun test`; bun:test types are not installed (no new deps).
import { describe, expect, test } from "bun:test";
import {
  isoToDayNum,
  dayNumToIso,
  shortDayLabel,
  dailyRange,
  buildDailyBuckets,
  outsideRange,
  dailyMetrics,
  defaultWindow,
  categoriesInBuckets,
} from "./budget-daily";

const ex = (expense_date, amount_ils, category = "food") => ({ expense_date, amount_ils, category });

describe("civil day arithmetic", () => {
  test("round-trips across month, year and leap boundaries", () => {
    for (const iso of ["1970-01-01", "2024-02-28", "2024-02-29", "2024-03-01", "2026-11-30", "2026-12-31", "2027-01-01"]) {
      expect(dayNumToIso(isoToDayNum(iso))).toBe(iso);
    }
    expect(isoToDayNum("1970-01-01")).toBe(0);
    expect(isoToDayNum("2024-03-01") - isoToDayNum("2024-02-28")).toBe(2);
    expect(isoToDayNum("2025-03-01") - isoToDayNum("2025-02-28")).toBe(1);
  });
  test("rejects garbage", () => {
    expect(isoToDayNum("")).toBeNull();
    expect(isoToDayNum(null)).toBeNull();
    expect(isoToDayNum("2026-13-01")).toBeNull();
  });
  test("accepts timestamp-ish strings by their date part", () => {
    expect(dayNumToIso(isoToDayNum("2026-11-28T23:30:00-05:00"))).toBe("2026-11-28");
  });
  test("short label", () => {
    expect(shortDayLabel("2026-11-28")).toBe("28.11");
    expect(shortDayLabel("2026-01-05")).toBe("5.1");
  });
});

describe("dailyRange", () => {
  test("uses trip dates", () => {
    expect(dailyRange("2026-11-27", "2026-12-03", [])).toEqual({ from: "2026-11-27", to: "2026-12-03" });
  });
  test("falls back to expense span when trip dates are missing or inverted", () => {
    const e = [ex("2026-11-30", 1), ex("2026-11-28", 1)];
    expect(dailyRange(null, null, e)).toEqual({ from: "2026-11-28", to: "2026-11-30" });
    expect(dailyRange("2026-12-05", "2026-12-01", e)).toEqual({ from: "2026-11-28", to: "2026-11-30" });
    expect(dailyRange(null, null, [])).toBeNull();
  });
});

describe("buildDailyBuckets", () => {
  test("fills empty days and groups by category", () => {
    const b = buildDailyBuckets(
      [ex("2026-11-28", 10), ex("2026-11-28", "5.5", "transport"), ex("2026-11-30", 7), ex("2026-11-28", 2)],
      "2026-11-28",
      "2026-12-01",
    );
    expect(b.map((x) => x.date)).toEqual(["2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"]);
    expect(b.map((x) => x.dayNumber)).toEqual([1, 2, 3, 4]);
    expect(b[0].total).toBeCloseTo(17.5);
    expect(b[0].byCategory).toEqual({ food: 12, transport: 5.5 });
    expect(b[0].count).toBe(3);
    expect(b[1]).toMatchObject({ total: 0, count: 0, byCategory: {} });
    expect(b[2].total).toBe(7);
  });
  test("ignores out-of-range and invalid rows", () => {
    const b = buildDailyBuckets([ex("2026-11-27", 99), ex("bad", 1), ex("2026-11-28", "x")], "2026-11-28", "2026-11-28");
    expect(b).toHaveLength(1);
    expect(b[0].total).toBe(0);
  });
  test("inverted range is empty", () => {
    expect(buildDailyBuckets([], "2026-12-02", "2026-12-01")).toEqual([]);
  });
});

describe("outsideRange", () => {
  test("counts and sums expenses outside the range", () => {
    const e = [ex("2026-10-01", 1000), ex("2026-11-28", 5), ex("2026-12-10", 3)];
    expect(outsideRange(e, "2026-11-28", "2026-12-01")).toEqual({ count: 2, total: 1003 });
  });
});

describe("dailyMetrics", () => {
  const b = buildDailyBuckets([ex("2026-11-28", 10), ex("2026-11-29", 30), ex("2026-12-01", 50)], "2026-11-28", "2026-12-02");
  test("max day and average over passed days (today included)", () => {
    const m = dailyMetrics(b, "2026-11-30");
    expect(m.rangeTotal).toBe(90);
    expect(m.maxDay.date).toBe("2026-12-01");
    expect(m.passedDays).toBe(3);
    expect(m.average).toBeCloseTo(40 / 3);
  });
  test("before the trip there is no average", () => {
    expect(dailyMetrics(b, "2026-11-01")).toMatchObject({ passedDays: 0, average: null });
  });
  test("after the trip all days count", () => {
    expect(dailyMetrics(b, "2027-01-01")).toMatchObject({ passedDays: 5, average: 18 });
  });
  test("no spending means no max day", () => {
    expect(dailyMetrics(buildDailyBuckets([], "2026-11-28", "2026-11-30"), "2026-11-29").maxDay).toBeNull();
  });
});

describe("defaultWindow", () => {
  const b = buildDailyBuckets([], "2026-11-01", "2026-11-30");
  test("short ranges show everything", () => {
    expect(defaultWindow(b.slice(0, 10), "2026-11-05")).toEqual({ start: 0, end: 10 });
  });
  test("ends at today mid-trip", () => {
    expect(defaultWindow(b, "2026-11-20")).toEqual({ start: 6, end: 20 });
  });
  test("clamps at both ends", () => {
    expect(defaultWindow(b, "2026-11-03")).toEqual({ start: 0, end: 14 });
    expect(defaultWindow(b, "2026-10-01")).toEqual({ start: 0, end: 14 });
    expect(defaultWindow(b, "2027-01-01")).toEqual({ start: 16, end: 30 });
  });
});

describe("categoriesInBuckets", () => {
  test("known order first, extras after", () => {
    const b = buildDailyBuckets([ex("2026-11-28", 1, "zzz"), ex("2026-11-28", 1, "transport"), ex("2026-11-29", 1, "food")], "2026-11-28", "2026-11-29");
    expect(categoriesInBuckets(b, ["food", "attraction", "transport"])).toEqual(["food", "transport", "zzz"]);
  });
});
