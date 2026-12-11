// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import {
  bestPlaces,
  compareVisitDate,
  budgetDiffLabel,
  buildTripSummary,
  dayStopPoints,
  flightDatesOf,
  formatKm,
  kmNumber,
  formatTripDates,
  localDateOf,
  pathKm,
  summaryShareText,
  visitedPlaces,
} from "./trip-summary";
import { haversine } from "./geo";

const TOKYO = { lat: 35.68, lng: 139.76 };
const KYOTO = { lat: 35.01, lng: 135.77 };
const km = (a, b) => haversine({ lat: a.lat, lon: a.lng }, { lat: b.lat, lon: b.lng });

const trip = (over = {}) => ({
  title: "יפן 2026",
  destination_country: "יפן",
  start_date: "2026-11-01",
  end_date: "2026-11-05",
  total_budget_ils: 0,
  ...over,
});

// Day 1 flight in, 2–3 Tokyo, 4 Kyoto, 5 flight home.
const days = [
  { id: "d1", date: "2026-11-01", day_number: 1, city_label: "תל אביב → טוקיו" },
  { id: "d2", date: "2026-11-02", day_number: 2, city_label: "טוקיו — שיבויה" },
  { id: "d3", date: "2026-11-03", day_number: 3, city_label: "טוקיו" },
  { id: "d4", date: "2026-11-04", day_number: 4, city_label: "טוקיו → קיוטו — פושימי" },
  { id: "d5", date: "2026-11-05", day_number: 5, city_label: "קיוטו → תל אביב" },
];
const flights = new Set(["2026-11-01", "2026-11-05"]);

const rec = (id, over = {}) => ({
  id, name: id, city: null, status: "visited", rating: null, review: null,
  visited_at: "2026-11-02T03:00:00Z", latitude: null, longitude: null, google_maps_url: null, photo_url: null, ...over,
});

const base = (over = {}) => ({
  trip: trip(),
  days,
  pointsByDayId: {},
  flightDates: flights,
  recs: [],
  expenses: [],
  today: "2026-12-01",
  ...over,
});

describe("helpers", () => {
  test("localDateOf keeps bare dates and reads timestamps in local time", () => {
    expect(localDateOf("2026-11-02")).toBe("2026-11-02");
    expect(localDateOf(null)).toBeNull();
    expect(localDateOf("garbage")).toBeNull();
    const d = new Date(2026, 10, 3, 23, 30);
    expect(localDateOf(d.toISOString())).toBe("2026-11-03");
  });

  test("formatKm rounds and marks as approximate", () => {
    expect(formatKm(7.4)).toBe("~7 ק״מ");
    expect(formatKm(1234)).toBe("~1,230 ק״מ");
  });

  test("kmNumber", () => {
    expect(kmNumber(0)).toBe("~0");
    expect(kmNumber(99.6)).toBe("~100");
    expect(kmNumber(12345)).toBe("~12,350");
  });

  test("formatTripDates", () => {
    expect(formatTripDates("2026-11-01", "2026-11-22")).toBe("01.11 – 22.11.2026");
    expect(formatTripDates("2026-12-28", "2027-01-04")).toBe("28.12.2026 – 04.01.2027");
    expect(formatTripDates(null, "2026-01-01")).toBe("");
  });

  test("pathKm sums consecutive hops", () => {
    expect(pathKm([])).toBe(0);
    expect(pathKm([TOKYO])).toBe(0);
    expect(pathKm([TOKYO, KYOTO, TOKYO])).toBeCloseTo(2 * km(TOKYO, KYOTO), 6);
  });
});

describe("phase and days", () => {
  test("before the trip: empty model", () => {
    const s = buildTripSummary(base({ today: "2026-10-01" }));
    expect(s.phase).toBe("before");
    expect(s.tripDays).toBe(5);
    expect(s.daysCounted).toBe(0);
    expect(s.cities).toEqual([]);
    expect(s.visited).toEqual([]);
  });

  test("after: all days counted", () => {
    const s = buildTripSummary(base());
    expect(s.phase).toBe("after");
    expect(s.daysCounted).toBe(5);
  });

  test("missing dates: unknown", () => {
    expect(buildTripSummary(base({ trip: trip({ start_date: null }) })).phase).toBe("unknown");
  });
});

describe("cities", () => {
  test("flight days are never cities; unique in order; transit day counts under its destination", () => {
    const s = buildTripSummary(base());
    expect(s.cities.map((c) => [c.name, c.days])).toEqual([["טוקיו", 2], ["קיוטו", 1]]);
    expect(s.route.map((r) => r.city)).toEqual(["טוקיו", "קיוטו"]);
  });

  test("flight day with expenses is still not a city here", () => {
    const s = buildTripSummary(base({ expenses: [{ expense_date: "2026-11-05", category: "food", amount_ils: 50 }] }));
    expect(s.cities.map((c) => c.name)).toEqual(["טוקיו", "קיוטו"]);
  });

  test("country-only label is not a city", () => {
    const d = [{ id: "x", date: "2026-11-02", day_number: 2, city_label: "יפן" }];
    const s = buildTripSummary(base({ days: d, flightDates: new Set() }));
    expect(s.cities).toEqual([]);
  });

  test("a city visited twice appears once in cities and twice in the route", () => {
    const d = [
      { id: "a", date: "2026-11-02", day_number: 2, city_label: "טוקיו" },
      { id: "b", date: "2026-11-03", day_number: 3, city_label: "קיוטו" },
      { id: "c", date: "2026-11-04", day_number: 4, city_label: "טוקיו" },
    ];
    const s = buildTripSummary(base({ days: d, flightDates: new Set() }));
    expect(s.cities.map((c) => c.name)).toEqual(["טוקיו", "קיוטו"]);
    expect(s.route.map((r) => r.city)).toEqual(["טוקיו", "קיוטו", "טוקיו"]);
  });
});

describe("kilometres", () => {
  test("within-day hops plus hops between city centers", () => {
    const t1 = { lat: 35.66, lng: 139.70 }, t2 = { lat: 35.71, lng: 139.80 };
    const k1 = { lat: 34.97, lng: 135.77 }, k2 = { lat: 35.03, lng: 135.78 };
    const s = buildTripSummary(base({ pointsByDayId: { d2: [t1, t2], d4: [k1, k2] } }));
    const tokyoCenter = { lat: (t1.lat + t2.lat) / 2, lng: (t1.lng + t2.lng) / 2 };
    const kyotoCenter = { lat: (k1.lat + k2.lat) / 2, lng: (k1.lng + k2.lng) / 2 };
    expect(s.cities[0].center.lat).toBeCloseTo(tokyoCenter.lat, 9);
    expect(s.km).toBeCloseTo(km(t1, t2) + km(k1, k2) + km(tokyoCenter, kyotoCenter), 6);
  });

  test("a day with one point adds nothing; a city without points is skipped in the chain", () => {
    const s = buildTripSummary(base({ pointsByDayId: { d2: [TOKYO] } }));
    expect(s.km).toBe(0);
    expect(s.cities[1].center).toBeNull();
  });

  test("flight-day points count within the day but not as a city center", () => {
    const s = buildTripSummary(base({ pointsByDayId: { d1: [TOKYO, KYOTO] } }));
    expect(s.km).toBeCloseTo(km(TOKYO, KYOTO), 6);
    expect(s.cities.every((c) => c.center === null)).toBe(true);
  });
});

describe("visited places", () => {
  test("only visited of the trip, one per place (name or provider id); best row kept", () => {
    const recs = [
      rec("Senso-ji", { rating: 4 }),
      rec("senso-ji ", { rating: 5, review: "מדהים", visited_at: "2026-11-03T03:00:00Z" }),
      rec("Fushimi", { provider_place_id: "P1", visited_at: "2026-11-04T03:00:00Z" }),
      rec("Fushimi Inari Taisha", { provider_place_id: "P1", rating: 3, visited_at: "2026-11-04T03:00:00Z" }),
      rec("Before", { visited_at: "2026-10-20T03:00:00Z" }),
      rec("Planned", { status: "want_to_visit" }),
    ];
    const v = visitedPlaces(recs, "2026-11-01");
    expect(v.map((r) => [r.name, r.rating])).toEqual([["senso-ji ", 5], ["Fushimi Inari Taisha", 3]]);
  });

  test("visited without visited_at counts and sorts last; dated before the trip does not count", () => {
    const recs = [
      rec("NoDate", { visited_at: null }),
      rec("Dated", { visited_at: "2026-11-02T03:00:00Z" }),
      rec("Before", { visited_at: "2026-10-31T03:00:00Z" }),
      rec("AfterEnd", { visited_at: "2026-11-09T03:00:00Z" }),
    ];
    expect(visitedPlaces(recs, "2026-11-01").map((r) => [r.name, r.date])).toEqual([
      ["Dated", "2026-11-02"],
      ["AfterEnd", "2026-11-09"],
      ["NoDate", null],
    ]);
    const s = buildTripSummary(base({ recs }));
    expect(s.visited.length).toBe(3);
    expect(s.visited.some((v) => v.name === "Before")).toBe(false);
    const noDate = s.visited.find((v) => v.name === "NoDate");
    expect(noDate.date).toBeNull();
    expect(noDate.city).toBeNull();
  });

  test("no date: city from the rec's own city; counted in that city", () => {
    const s = buildTripSummary(base({ recs: [rec("X", { visited_at: null, city: "Kyoto ", rating: 4 })] }));
    expect(s.visited[0].city).toBe("Kyoto");
    const s2 = buildTripSummary(base({ recs: [rec("Y", { visited_at: null, city: "קיוטו" })] }));
    expect(s2.cities.map((c) => [c.name, c.visitedCount])).toEqual([["טוקיו", 0], ["קיוטו", 1]]);
  });

  test("duplicate place: the dated row beats the undated one on equal rating", () => {
    const v = visitedPlaces([rec("A", { visited_at: null, rating: 4 }), rec("a", { visited_at: "2026-11-03T03:00:00Z", rating: 4 })], "2026-11-01");
    expect(v.map((r) => r.name)).toEqual(["a"]);
  });

  test("compareVisitDate: ascending, no date last", () => {
    expect(["2026-11-03", null, "2026-11-01"].sort(compareVisitDate)).toEqual(["2026-11-01", "2026-11-03", null]);
  });

  test("city comes from the trip day of the visit, else the rec city", () => {
    const recs = [
      rec("A", { visited_at: "2026-11-02T03:00:00Z", city: "Kyoto" }),
      rec("B", { visited_at: "2026-11-01T03:00:00Z", city: "קיוטו" }),
    ];
    const s = buildTripSummary(base({ recs }));
    expect(s.visited.find((v) => v.name === "A").city).toBe("טוקיו");
    expect(s.visited.find((v) => v.name === "B").city).toBe("קיוטו");
    expect(s.cities.map((c) => [c.name, c.visitedCount])).toEqual([["טוקיו", 1], ["קיוטו", 1]]);
  });

  test("best: top 5 by rating, then earliest; no ratings → empty", () => {
    const places = [
      { name: "a", rating: 4, date: "2026-11-03" },
      { name: "b", rating: 5, date: "2026-11-04" },
      { name: "c", rating: 4, date: "2026-11-02" },
      { name: "d", rating: null, date: "2026-11-01" },
      { name: "e", rating: 3, date: "2026-11-01" },
      { name: "f", rating: 2, date: "2026-11-01" },
      { name: "g", rating: 1, date: "2026-11-01" },
    ];
    expect(bestPlaces(places).map((p) => p.name)).toEqual(["b", "c", "a", "e", "f"]);
    // Same rating: no visit date goes last.
    expect(bestPlaces([{ name: "n", rating: 5, date: null }, { name: "m", rating: 5, date: "2026-11-04" }]).map((p) => p.name)).toEqual(["m", "n"]);
    expect(bestPlaces(places.map((p) => ({ ...p, rating: null })))).toEqual([]);
    const s = buildTripSummary(base({ recs: [rec("x"), rec("y")] }));
    expect(s.best).toEqual([]);
    expect(s.visited.length).toBe(2);
  });

  test("per-city top 3 names by rating", () => {
    const recs = ["p1", "p2", "p3", "p4"].map((n, i) => rec(n, { rating: i + 1 }));
    const s = buildTripSummary(base({ recs }));
    expect(s.cities[0].topNames).toEqual(["p4", "p3", "p2"]);
  });

  test("hero photo: best rated with a photo first", () => {
    const recs = [rec("a", { rating: 2, photo_url: "a.jpg" }), rec("b", { rating: 5, photo_url: "b.jpg" }), rec("c", { rating: 5 })];
    expect(buildTripSummary(base({ recs })).heroPhoto).toBe("b.jpg");
    expect(buildTripSummary(base({ recs: [rec("z")] })).heroPhoto).toBeNull();
  });
});

describe("money", () => {
  const expenses = [
    { expense_date: "2026-10-01", category: "accommodation", amount_ils: 1000 }, // prepaid
    { expense_date: "2026-11-02", category: "food", amount_ils: 300 },
    { expense_date: "2026-11-02", category: "transport", amount_ils: 100 },
    { expense_date: "2026-11-04", category: "food", amount_ils: 600 },
  ];

  test("total, average without prepaid, priciest day, top categories", () => {
    const s = buildTripSummary(base({ expenses }));
    expect(s.money.total).toBe(2000);
    expect(s.money.avgPerDay).toBe(1000 / 5);
    expect(s.money.priciestDay).toEqual({ date: "2026-11-04", city: "קיוטו", total: 600 });
    expect(s.money.topCategories).toEqual([
      { category: "accommodation", total: 1000, pct: 50 },
      { category: "food", total: 900, pct: 45 },
      { category: "transport", total: 100, pct: 5 },
    ]);
    // Per-city average per day from budget-daily (Tokyo: 400 over 2 days).
    expect(s.cities.map((c) => c.avgPerDay)).toEqual([200, 600]);
  });

  test("no budget: no comparison", () => {
    const s = buildTripSummary(base({ expenses }));
    expect(s.money.budget).toBeNull();
    expect(s.money.budgetDiff).toBeNull();
    expect(budgetDiffLabel(s.money, s.phase, String)).toBeNull();
  });

  test("budget: left over or overspent", () => {
    const under = buildTripSummary(base({ expenses, trip: trip({ total_budget_ils: 2500 }) }));
    expect(under.money.budgetDiff).toEqual({ kind: "under", amount: 500 });
    expect(budgetDiffLabel(under.money, "after", (n) => `₪${n}`)).toBe("סיימתם עם ₪500 עודף");
    const over = buildTripSummary(base({ expenses, trip: trip({ total_budget_ils: 1800 }) }));
    expect(budgetDiffLabel(over.money, "after", (n) => `₪${n}`)).toBe("חריגה של ₪200");
  });

  test("no expenses at all", () => {
    const s = buildTripSummary(base());
    expect(s.money.total).toBe(0);
    expect(s.money.priciestDay).toBeNull();
    expect(s.money.topCategories).toEqual([]);
  });
});

describe("mid-trip", () => {
  test("counts only up to today", () => {
    const recs = [
      rec("early", { visited_at: "2026-11-02T03:00:00Z" }),
      rec("undated", { visited_at: null }),
      rec("before", { visited_at: "2026-10-30T03:00:00Z" }),
    ];
    const expenses = [
      { expense_date: "2026-11-02", category: "food", amount_ils: 100 },
      { expense_date: "2026-11-04", category: "accommodation", amount_ils: 900 }, // booked ahead
    ];
    const s = buildTripSummary(base({ today: "2026-11-03", recs, expenses, trip: trip({ total_budget_ils: 3000 }) }));
    expect(s.phase).toBe("during");
    expect(s.daysCounted).toBe(3);
    expect(s.tripDays).toBe(5);
    expect(s.cities.map((c) => c.name)).toEqual(["טוקיו"]);
    expect(s.visited.map((v) => v.name)).toEqual(["early", "undated"]);
    expect(s.money.avgPerDay).toBeCloseTo(100 / 3, 9);
    expect(s.money.total).toBe(1000);
    expect(budgetDiffLabel(s.money, s.phase, (n) => `₪${n}`)).toBe("נשארו ₪2000 מהתקציב");
  });
});

describe("stop points", () => {
  test("flight entries skipped; linked recommendation resolves", () => {
    const entriesByDay = {
      d1: [{ id: "f", day_id: "d1", entry_type: "flight", title: "טיסה", latitude: 32, longitude: 34.8 }],
      d2: [
        { id: "s1", day_id: "d2", entry_type: "attraction", title: "x", latitude: 35.6, longitude: 139.7 },
        { id: "s2", day_id: "d2", entry_type: "note", title: "הערה", latitude: null, longitude: null },
        { id: "s3", day_id: "d2", entry_type: "attraction", title: "Senso", latitude: null, longitude: null, linked_recommendation_id: "r1" },
      ],
    };
    const recs = [{ id: "r1", name: "Senso-ji", city: null, latitude: 35.71, longitude: 139.79, google_maps_url: null }];
    const pts = dayStopPoints(days, entriesByDay, recs, []);
    expect(pts.d1).toBeUndefined();
    expect(pts.d2).toEqual([{ lat: 35.6, lng: 139.7 }, { lat: 35.71, lng: 139.79 }]);
    expect([...flightDatesOf(days, entriesByDay)]).toEqual(["2026-11-01"]);
  });
});

describe("share text", () => {
  test("lines for WhatsApp", () => {
    const recs = [rec("Senso-ji", { rating: 5 }), rec("Fushimi", { rating: 4, visited_at: "2026-11-04T03:00:00Z" })];
    const expenses = [{ expense_date: "2026-11-02", category: "food", amount_ils: 500 }];
    const s = buildTripSummary(base({ recs, expenses }));
    const text = summaryShareText(s, (n) => `₪${n}`, (c) => (c === "food" ? "אוכל" : c));
    expect(text.split("\n")).toEqual([
      "✈️ יפן 2026 · יפן",
      "📅 01.11 – 05.11.2026 · 5 ימים",
      "🏙️ טוקיו ← קיוטו",
      "📍 2 מקומות שביקרנו · \u2066~0\u2069 ק״מ",
      "⭐ הכי טובים: Senso-ji (5★), Fushimi (4★)",
      "💰 ₪500 · ₪100 ליום",
      "   אוכל 100%",
      "— TravelWay",
    ]);
  });
});
