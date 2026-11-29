// @ts-nocheck -- run with `bun test`; bun:test types are not installed (no new deps).
import { describe, expect, test } from "bun:test";
import {
  isoToDayNum,
  dayNumToIso,
  shortDayLabel,
  tripSpan,
  splitCities,
  primaryCity,
  paceStatus,
  computePace,
  prepaidExpenses,
  buildDayRows,
  filterRowsByCity,
  cityBreakdown,
  tripCities,
  categoriesPresent,
  maxDayTotal,
} from "./budget-daily";

const ex = (expense_date, amount_ils, category = "food", id = `${expense_date}-${amount_ils}-${category}`) => ({ id, expense_date, amount_ils, category });

describe("civil day arithmetic", () => {
  test("round-trips across month, year and leap boundaries", () => {
    for (const iso of ["1970-01-01", "2024-02-28", "2024-02-29", "2024-03-01", "2026-11-30", "2026-12-31", "2027-01-01"]) {
      expect(dayNumToIso(isoToDayNum(iso))).toBe(iso);
    }
    expect(isoToDayNum("1970-01-01")).toBe(0);
    expect(isoToDayNum("2024-03-01") - isoToDayNum("2024-02-28")).toBe(2);
  });
  test("rejects garbage, reads the date part of timestamps", () => {
    expect(isoToDayNum("")).toBeNull();
    expect(isoToDayNum(null)).toBeNull();
    expect(isoToDayNum("2026-13-01")).toBeNull();
    expect(dayNumToIso(isoToDayNum("2026-11-28T23:30:00-05:00"))).toBe("2026-11-28");
  });
  test("DD.MM label", () => {
    expect(shortDayLabel("2026-11-28")).toBe("28.11");
    expect(shortDayLabel("2026-01-05")).toBe("05.01");
  });
  test("tripSpan", () => {
    expect(tripSpan("2026-11-17", "2026-12-01")).toMatchObject({ length: 15 });
    expect(tripSpan("2026-12-02", "2026-12-01")).toBeNull();
    expect(tripSpan(null, "2026-12-01")).toBeNull();
  });
});

describe("cities", () => {
  test("split and primary city of a transit day", () => {
    expect(splitCities("Kawaguchiko → Kyoto")).toEqual(["Kawaguchiko", "Kyoto"]);
    expect(splitCities("Tokyo->Hakone -> Kyoto")).toEqual(["Tokyo", "Hakone", "Kyoto"]);
    expect(primaryCity("Kawaguchiko → Kyoto")).toBe("Kyoto");
    expect(primaryCity("Kyoto ← Osaka")).toBe("Kyoto");
    expect(primaryCity(" Tokyo ")).toBe("Tokyo");
    expect(primaryCity("")).toBeNull();
    expect(primaryCity(null)).toBeNull();
  });
  test("tripCities in date order without duplicates", () => {
    expect(tripCities({ "2026-11-19": "Tokyo → Kyoto", "2026-11-17": "Tokyo", "2026-11-18": "Tokyo", "2026-11-20": "Kyoto", "2026-11-21": null })).toEqual(["Tokyo", "Kyoto"]);
  });
});

describe("pace", () => {
  const start = "2026-11-17";
  const end = "2026-12-01"; // 15 days
  // An in-trip expense dated after today (hotel booked for day 15) is excluded
  // from the average, like prepaid ones; it still counts against the budget.
  const expenses = [ex("2026-09-01", 10881, "transport"), ex("2026-11-17", 1000), ex("2026-11-29", 2000), ex("2026-12-01", 3000, "accommodation")];

  test("average = in-trip expenses up to today / passed days incl. today; allowed = (budget − all) / days left incl. today", () => {
    const p = computePace({ expenses, start, end, today: "2026-11-29", budget: 30000 });
    expect(p.phase).toBe("during");
    expect(p.passedDays).toBe(13);
    expect(p.daysLeft).toBe(3);
    expect(p.inTripTotal).toBe(3000);
    expect(p.totalSpent).toBe(16881);
    expect(p.average).toBeCloseTo(3000 / 13);
    expect(p.allowed).toBeCloseTo((30000 - 16881) / 3);
    expect(p.status).toBe("good");
  });
  test("future-dated in-trip expense enters the average once its day arrives", () => {
    const p = computePace({ expenses, start, end, today: "2026-12-01", budget: 30000 });
    expect(p.inTripTotal).toBe(6000);
    expect(p.average).toBeCloseTo(6000 / 15);
    expect(p.daysLeft).toBe(1);
  });
  test("no budget: average only", () => {
    const p = computePace({ expenses, start, end, today: "2026-11-29", budget: 0 });
    expect(p.allowed).toBeNull();
    expect(p.status).toBeNull();
  });
  test("before the trip", () => {
    const p = computePace({ expenses, start, end, today: "2026-11-01", budget: 30000 });
    expect(p).toMatchObject({ phase: "before", passedDays: 0, daysLeft: 15, average: null, status: null });
    expect(p.allowed).toBeCloseTo((30000 - 16881) / 15);
  });
  test("after the trip: no allowed", () => {
    const p = computePace({ expenses, start, end, today: "2026-12-05", budget: 30000 });
    expect(p).toMatchObject({ phase: "after", passedDays: 15, daysLeft: 0, allowed: null, status: null });
    expect(p.average).toBeCloseTo(400);
  });
  test("missing trip dates", () => {
    expect(computePace({ expenses, start: null, end: null, today: "2026-11-29", budget: 1 }).phase).toBe("unknown");
  });
  test("status thresholds", () => {
    expect(paceStatus(100, 100)).toBe("good");
    expect(paceStatus(115, 100)).toBe("warn");
    expect(paceStatus(115.01, 100)).toBe("over");
    expect(paceStatus(10, 0)).toBe("over");
    expect(paceStatus(10, -5)).toBe("over");
    expect(paceStatus(0, 0)).toBe("good");
    expect(paceStatus(null, 100)).toBeNull();
  });
});

describe("prepaidExpenses", () => {
  const start = "2026-11-17";
  const end = "2026-12-01";
  const list = [ex("2026-12-10", 3), ex("2026-11-20", 5), ex("2026-10-01", 1000), ex("2026-11-30", 70, "accommodation"), ex("2026-09-15", 20)];

  test("before the trip and after today, grouped and sorted", () => {
    const r = prepaidExpenses(list, start, end, "2026-11-29");
    expect(r.groups.beforeTrip.map((x) => x.expense_date)).toEqual(["2026-09-15", "2026-10-01"]);
    expect(r.groups.upcoming.map((x) => x.expense_date)).toEqual(["2026-11-30", "2026-12-10"]);
    expect(r.groups.afterTrip).toEqual([]);
    expect(r.items).toHaveLength(4);
    expect(r.total).toBe(1093);
  });
  test("matches the pace split: average part + prepaid = total", () => {
    const today = "2026-11-29";
    const p = computePace({ expenses: list, start, end, today, budget: 0 });
    expect(p.inTripTotal + prepaidExpenses(list, start, end, today).total).toBe(p.totalSpent);
  });
  test("after the trip, expenses dated past the end but not after today are their own group", () => {
    const r = prepaidExpenses(list, start, end, "2026-12-20");
    expect(r.groups.afterTrip.map((x) => x.expense_date)).toEqual(["2026-12-10"]);
    expect(r.groups.upcoming).toEqual([]);
  });
  test("no trip dates → nothing is prepaid", () => {
    expect(prepaidExpenses([ex("2026-10-01", 1)], null, null, "2026-11-29").items).toEqual([]);
  });
});

describe("buildDayRows", () => {
  const cityByDate = { "2026-11-17": "Tokyo", "2026-11-18": "Tokyo", "2026-11-19": "Kawaguchiko → Kyoto", "2026-11-20": "Kyoto" };
  const expenses = [
    ex("2026-11-17", 100),
    ex("2026-11-17", 50, "transport"),
    ex("2026-11-19", 300, "transport"),
    ex("2026-11-20", 40),
    ex("2026-11-25", 999, "accommodation"), // future
    ex("2026-10-01", 5000, "transport"), // prepaid
  ];
  const base = { expenses, start: "2026-11-17", end: "2026-11-30", today: "2026-11-20", cityByDate, range: "all", category: null };

  test("start..today, newest first, future omitted, empty days kept", () => {
    const rows = buildDayRows(base);
    expect(rows.map((r) => r.date)).toEqual(["2026-11-20", "2026-11-19", "2026-11-18", "2026-11-17"]);
    expect(rows.map((r) => r.dayNumber)).toEqual([4, 3, 2, 1]);
    expect(rows[0].isToday).toBe(true);
    expect(rows[2]).toMatchObject({ total: 0, items: [], byCategory: {} });
    expect(rows[3].total).toBe(150);
    expect(rows[3].byCategory).toEqual({ food: 100, transport: 50 });
    expect(rows[1]).toMatchObject({ cityLabel: "Kawaguchiko → Kyoto", city: "Kyoto" });
  });
  test("week = last 7 days up to today", () => {
    const rows = buildDayRows({ ...base, today: "2026-11-29", range: "week" });
    expect(rows[0].date).toBe("2026-11-29");
    expect(rows.at(-1).date).toBe("2026-11-23");
    expect(rows).toHaveLength(7);
  });
  test("category filter", () => {
    const rows = buildDayRows({ ...base, category: "transport" });
    expect(rows.find((r) => r.date === "2026-11-17").total).toBe(50);
    expect(rows.find((r) => r.date === "2026-11-20").total).toBe(0);
  });
  test("after the trip all days, before the trip none", () => {
    expect(buildDayRows({ ...base, today: "2026-12-05" })).toHaveLength(14);
    expect(buildDayRows({ ...base, today: "2026-12-05" })[0].isToday).toBe(false);
    expect(buildDayRows({ ...base, today: "2026-11-01" })).toEqual([]);
  });
  test("city filter, breakdown and bar scale", () => {
    const rows = buildDayRows(base);
    expect(filterRowsByCity(rows, "Kyoto").map((r) => r.date)).toEqual(["2026-11-20", "2026-11-19"]);
    expect(filterRowsByCity(rows, null)).toHaveLength(4);
    expect(cityBreakdown(rows)).toEqual([
      { city: "Tokyo", days: 2, total: 150, average: 75 },
      { city: "Kyoto", days: 2, total: 340, average: 170 },
    ]);
    expect(maxDayTotal(rows)).toBe(300);
    expect(maxDayTotal([])).toBe(0);
  });
});

describe("categoriesPresent", () => {
  test("known order first, extras after, zeros ignored", () => {
    expect(categoriesPresent([{ zzz: 1, transport: 2 }, { food: 1, shopping: 0 }], ["food", "shopping", "transport"])).toEqual(["food", "transport", "zzz"]);
  });
});
