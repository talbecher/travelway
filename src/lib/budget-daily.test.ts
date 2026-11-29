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
  cityBreakdown,
  categoriesPresent,
  maxDayTotal,
  extractCity,
  categoryTotals,
  categoryAmounts,
  amountTone,
  barPercent,
  buildTripDays,
  isRealCityDay,
  computeOutlook,
  hebrewWeekday,
  targetDiff,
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
  test("extractCity: text before ' — ', last city of a transit day", () => {
    expect(extractCity("Tokyo — Meiji Jingu, Harajuku, Shibuya")).toBe("Tokyo");
    expect(extractCity("Kawaguchiko → Kyoto — Fushimi Inari")).toBe("Kyoto");
    expect(extractCity("Kawaguchiko → Kyoto")).toBe("Kyoto");
    expect(extractCity("Osaka – Dotonbori")).toBe("Osaka");
    expect(extractCity("Kyoto")).toBe("Kyoto");
    // A hyphen inside a name is not a title separator.
    expect(extractCity("Ise-Shima")).toBe("Ise-Shima");
    expect(extractCity("  ")).toBeNull();
    expect(extractCity(null)).toBeNull();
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
  const base = { expenses, start: "2026-11-17", end: "2026-11-30", today: "2026-11-20", cityByDate };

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
  test("full day titles are reduced to the city", () => {
    const rows = buildDayRows({ ...base, cityByDate: { "2026-11-17": "Tokyo — Meiji Jingu, Harajuku", "2026-11-19": "Kawaguchiko → Kyoto — Fushimi Inari" } });
    expect(rows.find((r) => r.date === "2026-11-17")).toMatchObject({ city: "Tokyo", cityLabel: "Tokyo — Meiji Jingu, Harajuku" });
    expect(rows.find((r) => r.date === "2026-11-19").city).toBe("Kyoto");
    expect(rows.find((r) => r.date === "2026-11-18")).toMatchObject({ city: null, cityLabel: null });
  });
  test("after the trip all days, before the trip none", () => {
    expect(buildDayRows({ ...base, today: "2026-12-05" })).toHaveLength(14);
    expect(buildDayRows({ ...base, today: "2026-12-05" })[0].isToday).toBe(false);
    expect(buildDayRows({ ...base, today: "2026-11-01" })).toEqual([]);
  });
  test("city breakdown and bar scale", () => {
    const rows = buildDayRows(base);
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

describe("categoryTotals / categoryAmounts", () => {
  const list = [ex("2026-11-17", 100), ex("2026-11-18", 300, "transport"), ex("2026-11-18", 50), ex("2026-11-19", 150, "shopping"), ex("2026-11-19", 0, "other")];
  test("largest first, counts, zeros dropped", () => {
    expect(categoryTotals(list, ["food", "attraction", "transport", "shopping", "other"])).toEqual([
      { category: "transport", total: 300, count: 1 },
      { category: "food", total: 150, count: 2 },
      { category: "shopping", total: 150, count: 1 },
    ]);
  });
  test("ties fall back to the known order", () => {
    const t = categoryTotals([ex("2026-11-17", 5, "shopping"), ex("2026-11-17", 5, "food")], ["food", "shopping"]);
    expect(t.map((x) => x.category)).toEqual(["food", "shopping"]);
  });
  test("amounts per category", () => {
    expect(categoryAmounts(list)).toEqual({ food: 150, transport: 300, shopping: 150, other: 0 });
  });
});

describe("amountTone / barPercent", () => {
  test("over only when above the allowance", () => {
    expect(amountTone(100, 100)).toBe("ok");
    expect(amountTone(100.5, 100)).toBe("over");
    expect(amountTone(10, -5)).toBe("over");
    expect(amountTone(0, -5)).toBe("over");
    expect(amountTone(100, null)).toBeNull();
  });
  test("bar widths", () => {
    expect(barPercent(50, 200)).toBe(25);
    expect(barPercent(1, 1000)).toBe(2);
    expect(barPercent(0, 100)).toBe(0);
    expect(barPercent(10, 0)).toBe(0);
    expect(barPercent(300, 200)).toBe(100);
  });
});

describe("buildTripDays / isRealCityDay", () => {
  const cityByDate = { "2026-11-17": "יפן", "2026-11-18": "Tokyo — Meiji Jingu", "2026-11-19": "טיסה ליפן", "2026-11-20": "Kyoto" };
  const base = {
    expenses: [ex("2026-11-18", 100), ex("2026-11-21", 50, "accommodation")],
    start: "2026-11-17",
    end: "2026-11-21",
    today: "2026-11-19",
    cityByDate,
    country: "יפן",
    flightDates: new Set(["2026-11-17", "2026-11-20"]),
  };
  test("all trip days with future flags and flight days", () => {
    const d = buildTripDays(base);
    expect(d.map((x) => x.date)).toEqual(["2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21"]);
    expect(d.map((x) => x.isFuture)).toEqual([false, false, false, true, true]);
    expect(d[2].isToday).toBe(true);
    expect(d[4].total).toBe(50);
    expect(d[0].isFlight).toBe(true);
  });
  test("country-only, flight-word and empty flight days are not city days", () => {
    const d = buildTripDays(base);
    expect(d.map((x) => x.city)).toEqual([null, "Tokyo", null, null, null]);
    expect(cityBreakdown(d.filter((x) => !x.isFuture))).toEqual([{ city: "Tokyo", days: 1, total: 100, average: 100 }]);
  });
  test("a flight day with spending in a real city still counts", () => {
    expect(isRealCityDay({ label: "Kyoto", city: "Kyoto", isFlight: true, total: 30 })).toBe(true);
    expect(isRealCityDay({ label: "Kyoto", city: "Kyoto", isFlight: true, total: 0 })).toBe(false);
    expect(isRealCityDay({ label: "Japan", city: "Japan", country: " japan " })).toBe(false);
    expect(isRealCityDay({ label: null, city: null })).toBe(false);
  });
  test("buildDayRows is the passed part, newest first", () => {
    expect(buildDayRows(base).map((r) => r.date)).toEqual(["2026-11-19", "2026-11-18", "2026-11-17"]);
  });
});

describe("computeOutlook", () => {
  const start = "2026-11-17";
  const end = "2026-12-01"; // 15 days
  // 13 days passed incl. today (11-29), 3 left incl. today.
  const expenses = [
    ex("2026-09-01", 10000, "transport"), // prepaid
    ex("2026-11-17", 12000),
    ex("2026-11-29", 1000), // today
    ex("2026-11-30", 500, "accommodation"), // upcoming, not in the average
  ];
  const o = computeOutlook({ expenses, start, end, today: "2026-11-29", budget: 30000 });

  test("today, allowance and remaining", () => {
    expect(o.todaySpent).toBe(1000);
    // (30000 − (23500 − 1000)) / 3 = 2500
    expect(o.allowedPerDay).toBeCloseTo(2500);
    expect(o.remainingToday).toBeCloseTo(1500);
  });
  test("projection, gap and save per day", () => {
    const avg = 13000 / 13; // 1000
    expect(o.pace.average).toBeCloseTo(avg);
    // 23500 + max(0, 1000 − 1000) + 1000 × 2 = 25500
    expect(o.projected).toBeCloseTo(25500);
    expect(o.gap).toBeCloseTo(-4500);
    expect(o.savePerDay).toBeNull();
    expect(o.spentPct).toBeCloseTo(23500 / 30000);
    expect(o.timePct).toBeCloseTo(13 / 15);
    expect(o.tripDays).toBe(15);
  });
  test("over budget: save per day = gap / days left incl. today", () => {
    const x = computeOutlook({ expenses, start, end, today: "2026-11-29", budget: 24000 });
    expect(x.gap).toBeCloseTo(1500);
    expect(x.savePerDay).toBeCloseTo(500);
    // (24000 − 22500) / 3 = 500, spent 1000 → over by 500
    expect(x.remainingToday).toBeCloseTo(-500);
  });
  test("nothing spent yet today: the rest of today's average is projected", () => {
    const x = computeOutlook({ expenses: expenses.filter((e) => e.expense_date !== "2026-11-29"), start, end, today: "2026-11-29", budget: 30000 });
    const avg = 12000 / 13;
    expect(x.todaySpent).toBe(0);
    expect(x.projected).toBeCloseTo(22500 + avg + avg * 2);
  });
  test("before and after the trip, and without budget", () => {
    const before = computeOutlook({ expenses, start, end, today: "2026-11-01", budget: 30000 });
    expect(before).toMatchObject({ projected: null, gap: null, allowedPerDay: null, todaySpent: 0, timePct: 0 });
    const after = computeOutlook({ expenses, start, end, today: "2026-12-10", budget: 30000 });
    expect(after).toMatchObject({ projected: 23500, gap: -6500, savePerDay: null, allowedPerDay: null, timePct: 1 });
    const none = computeOutlook({ expenses, start, end, today: "2026-11-29", budget: 0 });
    expect(none).toMatchObject({ allowedPerDay: null, gap: null, spentPct: null });
    expect(none.projected).toBeCloseTo(25500);
  });
});

describe("hebrewWeekday / targetDiff", () => {
  test("weekday from the date string only", () => {
    expect(hebrewWeekday("2026-11-29")).toBe("יום ראשון");
    expect(hebrewWeekday("2026-11-28")).toBe("שבת");
    expect(hebrewWeekday("2026-12-04")).toBe("יום שישי");
    expect(hebrewWeekday("1970-01-01")).toBe("יום חמישי");
    expect(hebrewWeekday("1969-12-31")).toBe("יום רביעי");
    expect(hebrewWeekday("2024-02-29")).toBe("יום חמישי");
    expect(hebrewWeekday("nope")).toBeNull();
  });
  test("same weekday whatever the process time zone", () => {
    const tz = process.env.TZ;
    for (const zone of ["Pacific/Kiritimati", "Pacific/Pago_Pago", "Asia/Jerusalem"]) {
      process.env.TZ = zone;
      expect(hebrewWeekday("2026-11-29")).toBe("יום ראשון");
    }
    process.env.TZ = tz;
  });
  test("difference from the daily target", () => {
    expect(targetDiff(800, 1000)).toEqual({ kind: "under", amount: 200 });
    expect(targetDiff(1250.4, 1000)).toEqual({ kind: "over", amount: 250 });
    expect(targetDiff(1000, 1000.2)).toEqual({ kind: "exact", amount: 0 });
    expect(targetDiff(50, -10)).toEqual({ kind: "over", amount: 50 });
    expect(targetDiff(50, null)).toBeNull();
  });
});

describe("computeOutlook — lodging is not projected twice", () => {
  // Days 11-17..11-29: food 700 + lodging 300 each (avg 1,000 = 700 other + 300 lodging).
  // 11-30 lodging already booked (300); 12-01 has none yet.
  const start = "2026-11-17";
  const end = "2026-12-01";
  const list = [];
  for (let d = 17; d <= 29; d++) {
    list.push(ex(`2026-11-${d}`, 700, "food"), ex(`2026-11-${d}`, 300, "accommodation"));
  }
  list.push(ex("2026-11-30", 300, "accommodation"));
  const o = computeOutlook({ expenses: list, start, end, today: "2026-11-29", budget: 20000 });

  test("future days get the non-lodging average; lodging only where none is booked", () => {
    expect(o.pace.totalSpent).toBe(13300);
    // 13,300 + max(0, 700 − 700) + 700 × 2 + 300 × 1 (12-01 only)
    expect(o.projected).toBeCloseTo(15000);
    // #30: 13,300 + 0 + 1,000 × 2 — 11-30's booked night counted again
    expect(o.projectedNaive).toBeCloseTo(15300);
  });
  test("status thresholds use 5% of the budget", () => {
    expect(computeOutlook({ expenses: list, start, end, today: "2026-11-29", budget: 15000 }).status).toBe("good");
    expect(computeOutlook({ expenses: list, start, end, today: "2026-11-29", budget: 14500 }).status).toBe("warn"); // gap 500 ≤ 725
    expect(computeOutlook({ expenses: list, start, end, today: "2026-11-29", budget: 14000 }).status).toBe("over"); // gap 1,000 > 700
    expect(computeOutlook({ expenses: list, start, end, today: "2026-11-29", budget: 0 }).status).toBeNull();
  });
});
