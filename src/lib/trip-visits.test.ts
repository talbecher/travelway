// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { buildReviewDays, classifyReviewLevel, isCashWithdrawal, mergeTripVisits, rankVisits, requiredReviewCount, reviewCount, splitReviewLevels } from "./trip-visits";
import { buildTripSummary } from "./trip-summary";

const DAYS = [
  { id: "d1", date: "2026-11-01" },
  { id: "d2", date: "2026-11-02" },
];

const rec = (id, over = {}) => ({
  id, name: id, city: null, status: "wishlist", rating: null, review: null, visited_at: null,
  latitude: null, longitude: null, google_maps_url: null, provider_place_id: null, ...over,
});
const stop = (id, day_id, over = {}) => ({
  id, day_id, entry_type: "attraction", title: id, location_name: null, latitude: null, longitude: null,
  google_maps_url: null, linked_recommendation_id: null, linked_hotel_id: null, display_order: 0, ...over,
});
const exp = (id, over = {}) => ({
  id, expense_date: "2026-11-01", category: "food", amount_ils: 50, location_name: null, description: null,
  linked_recommendation_id: null, ...over,
});

const merge = (over = {}) =>
  mergeTripVisits({ recs: [], days: DAYS, stopsByDayId: {}, expenses: [], tripStart: "2026-11-01", ...over });
const view = (items) => items.map((v) => [v.key, v.name, v.date, v.visited, v.sources.join("+")]);

describe("sources", () => {
  test("a: visited recommendations (dated before the trip left out; no date counts)", () => {
    const recs = [
      rec("A", { status: "visited", visited_at: "2026-11-02T08:00:00Z" }),
      rec("B", { status: "visited" }),
      rec("Old", { status: "visited", visited_at: "2026-10-01T08:00:00Z" }),
      rec("Wish"),
      rec("Skip", { status: "skipped" }),
    ];
    expect(view(merge({ recs }))).toEqual([
      ["rec:A", "A", "2026-11-02", true, "rec"],
      ["rec:B", "B", null, true, "rec"],
    ]);
  });

  test("b: attraction / food stops of counted days; other types and other days not", () => {
    const stopsByDayId = {
      d1: [stop("Temple", "d1"), stop("Ramen Bar", "d1", { entry_type: "food", display_order: 1 }), stop("Train", "d1", { entry_type: "transport" })],
      d3: [stop("Future", "d3")],
    };
    expect(view(merge({ stopsByDayId }))).toEqual([
      ["stop:Temple", "Temple", "2026-11-01", false, "stop"],
      ["stop:Ramen Bar", "Ramen Bar", "2026-11-01", false, "stop"],
    ]);
  });

  test("b: a stop whose recommendation is skipped is not counted; wishlist link keeps the rec", () => {
    const recs = [rec("S", { status: "skipped" }), rec("W")];
    const stopsByDayId = { d1: [stop("x", "d1", { linked_recommendation_id: "S" }), stop("y", "d1", { linked_recommendation_id: "W" })] };
    const items = merge({ recs, stopsByDayId });
    expect(view(items)).toEqual([["rec:W", "W", "2026-11-01", false, "stop"]]);
    expect(items[0].rec.id).toBe("W");
  });

  test("c: expenses naming a place on counted days; lodging / transport / no place / other days not", () => {
    const expenses = [
      exp("e1", { location_name: "Nishiki Market, Kyoto" }),
      exp("e2", { category: "accommodation", location_name: "Hotel" }),
      exp("e3", { category: "transport", location_name: "Kyoto Station" }),
      exp("e4", { location_name: null, description: "snacks" }),
      exp("e5", { location_name: "Elsewhere", expense_date: "2026-11-05" }),
    ];
    expect(view(merge({ expenses }))).toEqual([["expense:e1", "Nishiki Market", "2026-11-01", false, "expense"]]);
  });

  test("local exclusions (\"לא נספר\")", () => {
    const stopsByDayId = { d1: [stop("Temple", "d1")] };
    const expenses = [exp("e1", { location_name: "Cafe" })];
    const items = merge({ stopsByDayId, expenses, excluded: { stops: new Set(["Temple"]), expenses: new Set(["e1"]) } });
    expect(items).toEqual([]);
  });
});

describe("no duplicates", () => {
  test("linked stop + visited rec + linked expense → one place, the stop's day", () => {
    const recs = [rec("Senso-ji", { status: "visited", rating: 5, visited_at: "2026-11-20T08:00:00Z" })];
    const stopsByDayId = { d2: [stop("s1", "d2", { title: "מקדש סנסו", linked_recommendation_id: "Senso-ji", display_order: 3 })] };
    const expenses = [exp("e1", { expense_date: "2026-11-02", linked_recommendation_id: "Senso-ji", category: "attraction" })];
    const items = merge({ recs, stopsByDayId, expenses });
    expect(view(items)).toEqual([["rec:Senso-ji", "Senso-ji", "2026-11-02", true, "rec+stop+expense"]]);
    expect(items[0].rating).toBe(5);
    expect(items[0].order).toBe(3);
  });

  test("an unlinked stop joins the saved recommendation it names (#36 name rule)", () => {
    const recs = [rec("Fushimi Inari Taisha", { status: "visited", latitude: 34.967, longitude: 135.772 })];
    const stopsByDayId = { d1: [stop("s", "d1", { title: "Fushimi Inari" })] };
    expect(view(merge({ recs, stopsByDayId }))).toEqual([["rec:Fushimi Inari Taisha", "Fushimi Inari Taisha", "2026-11-01", true, "rec+stop"]]);
  });

  test("duplicate rec rows of one place fold, also through a stop linked to the other row", () => {
    const recs = [
      rec("r1", { name: "Nara Park", status: "visited", rating: 4 }),
      rec("r2", { name: "nara park ", status: "wishlist" }),
    ];
    const stopsByDayId = { d1: [stop("s", "d1", { linked_recommendation_id: "r2" })] };
    const items = merge({ recs, stopsByDayId });
    expect(items.length).toBe(1);
    expect(items[0].rec.id).toBe("r1");
    expect(items[0].visited).toBe(true);
  });

  test("the same unlinked stop on two days is one place (first day)", () => {
    const stopsByDayId = { d1: [stop("a", "d1", { title: "Dotonbori" })], d2: [stop("b", "d2", { title: "dotonbori" })] };
    const items = merge({ stopsByDayId });
    expect(view(items)).toEqual([["stop:a", "Dotonbori", "2026-11-01", false, "stop"]]);
    expect(items[0].stops.map((s) => s.id)).toEqual(["a", "b"]);
  });

  test("an unlinked expense joins the same day's stop it names", () => {
    const stopsByDayId = { d1: [stop("s", "d1", { title: "Ichiran Shibuya", entry_type: "food" })] };
    const expenses = [exp("e1", { location_name: "Ichiran Shibuya, Tokyo" }), exp("e2", { location_name: "Ichiran Shibuya", expense_date: "2026-11-02" })];
    const items = merge({ stopsByDayId, expenses });
    expect(view(items)).toEqual([["stop:s", "Ichiran Shibuya", "2026-11-01", false, "stop+expense"]]);
    expect(items[0].expenses.map((x) => x.id)).toEqual(["e1", "e2"]);
  });
});

describe("ranking", () => {
  test("rated first, then trip order", () => {
    const items = [
      { name: "late", rating: null, date: "2026-11-02", order: 0 },
      { name: "early", rating: null, date: "2026-11-01", order: 2 },
      { name: "first", rating: null, date: "2026-11-01", order: 1 },
      { name: "rated", rating: 3, date: "2026-11-02", order: 5 },
      { name: "top", rating: 5, date: null, order: 0 },
    ];
    expect(rankVisits(items).map((x) => x.name)).toEqual(["top", "rated", "first", "early", "late"]);
  });
});

describe("review days", () => {
  test("pending per day, wishlist within 500 m of that day's stops, closest day only", () => {
    const recs = [
      rec("Linked"),
      rec("Near", { latitude: 35.0, longitude: 135.0 }),
      rec("Far", { latitude: 35.01, longitude: 135.0 }), // ~1.1 km
      rec("Visited", { status: "visited", latitude: 35.0, longitude: 135.0 }),
      rec("Skip", { status: "skipped", latitude: 35.0, longitude: 135.0 }),
    ];
    const stopsByDayId = { d1: [stop("s1", "d1", { linked_recommendation_id: "Linked" })], d2: [stop("s2", "d2")] };
    const visits = merge({ recs, stopsByDayId });
    const days = buildReviewDays({
      visits,
      days: DAYS,
      pointsByDayId: { d1: [{ lat: 35.003, lng: 135.0 }], d2: [{ lat: 35.0005, lng: 135.0 }] },
      recs,
    });
    expect(days.map((d) => [d.date, d.pending.map((v) => v.name), d.nearby.map((n) => n.rec.name)])).toEqual([
      ["2026-11-01", ["Linked"], []],
      ["2026-11-02", ["s2"], ["Near"]],
    ]);
    expect(reviewCount(days)).toBe(3);
  });
});

describe("summary with the three sources", () => {
  const trip = { title: "T", destination_country: "יפן", start_date: "2026-11-01", end_date: "2026-11-02", total_budget_ils: 0 };
  const days = [
    { id: "d1", date: "2026-11-01", day_number: 1, city_label: "טוקיו" },
    { id: "d2", date: "2026-11-02", day_number: 2, city_label: "קיוטו" },
  ];

  test("count includes recs, stops and expenses; best only rated; city top names rated first", () => {
    const recs = [rec("Shibuya Sky", { status: "visited", rating: 4, visited_at: "2026-11-01T08:00:00Z" })];
    const stopsByDayId = {
      d1: [stop("Meiji", "d1", { display_order: 0 }), stop("Ueno", "d1", { display_order: 1 })],
      d2: [stop("Kinkaku", "d2")],
    };
    const expenses = [{ id: "e1", expense_date: "2026-11-02", category: "food", amount_ils: 40, location_name: "Nishiki Market" }];
    const s = buildTripSummary({ trip, days, pointsByDayId: {}, flightDates: new Set(), recs, expenses, today: "2026-12-01", stopsByDayId });
    expect(s.visited.length).toBe(5);
    expect(s.best.map((b) => b.name)).toEqual(["Shibuya Sky"]);
    expect(s.cities.map((c) => [c.name, c.visitedCount, c.topNames])).toEqual([
      ["טוקיו", 3, ["Shibuya Sky", "Meiji", "Ueno"]],
      ["קיוטו", 2, ["Kinkaku", "Nishiki Market"]],
    ]);
  });
});

import { heroCandidates } from "./trip-visits";

describe("hero photo candidates", () => {
  test("attraction + Places id + (visited or on the itinerary); skipped / food / no place id out", () => {
    const recs = [
      rec("Visited", { type: "attraction", provider_place_id: "p1", status: "visited", rating: 4 }),
      rec("OnRoute", { type: "attraction", provider_place_id: "p2" }),
      rec("Matched", { name: "Matched", type: "attraction", provider_place_id: "p3", latitude: 35, longitude: 135 }),
      rec("Wish", { type: "attraction", provider_place_id: "p4" }),
      rec("Food", { type: "food", provider_place_id: "p5", status: "visited" }),
      rec("NoPlace", { type: "attraction", status: "visited" }),
      rec("Skip", { type: "attraction", provider_place_id: "p6", status: "skipped" }),
    ];
    const stopsByDayId = { d1: [stop("x", "d1", { linked_recommendation_id: "OnRoute" }), stop("Matched", "d1")] };
    const visits = merge({ recs, stopsByDayId });
    expect(heroCandidates({ recs, stopsByDayId, visits }).map((r) => r.id)).toEqual(["Visited", "Matched", "OnRoute"]);
  });
});

describe("hero photo candidates: trip places only", () => {
  test("a place visited before the trip and a duplicate row are not offered", () => {
    const recs = [
      rec("A", { name: "Senso-ji", type: "attraction", provider_place_id: "p1", status: "visited", rating: 5 }),
      rec("A2", { name: "senso-ji ", type: "attraction", provider_place_id: "p1", status: "visited", rating: null }),
      rec("Old", { type: "attraction", provider_place_id: "p9", status: "visited", visited_at: "2026-10-01T08:00:00Z", rating: 5 }),
    ];
    const visits = merge({ recs });
    expect(heroCandidates({ recs, stopsByDayId: {}, visits }).map((r) => r.id)).toEqual(["A"]);
  });
});

describe("same-name fallback (no second recommendation)", () => {
  test("a located stop 0.3–5 km from the saved point of the same name joins it", () => {
    const recs = [rec("Ueno", { name: "Ueno Park", latitude: 35.71, longitude: 139.77 })];
    const stopsByDayId = { d1: [stop("s", "d1", { title: "ueno park", latitude: 35.69, longitude: 139.76 })] }; // ~2.4 km
    const items = merge({ recs, stopsByDayId });
    expect(items.map((v) => [v.key, v.visited])).toEqual([["rec:Ueno", false]]);
  });

  test("farther than 5 km and no shared city → no match", () => {
    const recs = [rec("Ueno", { name: "Ueno Park", latitude: 35.71, longitude: 139.77 })];
    const stopsByDayId = { d1: [stop("s", "d1", { title: "ueno park", latitude: 35.68, longitude: 139.70 })] }; // ~7 km
    expect(merge({ recs, stopsByDayId }).map((v) => v.key)).toEqual(["stop:s"]);
  });

  test("same city (day city = recommendation city), no points → match", () => {
    const recs = [rec("Ichi", { name: "Ichiran", city: "קיוטו" })];
    const days = [{ id: "d1", date: "2026-11-01", city: "קיוטו" }];
    const stopsByDayId = { d1: [stop("s", "d1", { title: "Ichiran", entry_type: "food" })] };
    expect(merge({ recs, days, stopsByDayId }).map((v) => v.key)).toEqual(["rec:Ichi"]);
  });

  test("Ichiran in Kyoto does not match a saved Ichiran in Tokyo (city, point, or both)", () => {
    const tokyo = rec("IchiTokyo", { name: "Ichiran", city: "טוקיו", status: "visited", rating: 4, latitude: 35.6595, longitude: 139.7005 });
    const days = [{ id: "d1", date: "2026-11-01", city: "קיוטו" }];
    // Located stop in Kyoto (~365 km away), the day's city Kyoto.
    const located = { d1: [stop("s", "d1", { title: "Ichiran", entry_type: "food", latitude: 35.0037, longitude: 135.7681 })] };
    const items = merge({ recs: [tokyo], days, stopsByDayId: located });
    expect(items.map((v) => [v.key, v.rec?.id ?? null, v.stops.map((x) => x.id)])).toEqual([
      ["stop:s", null, ["s"]],
      ["rec:IchiTokyo", "IchiTokyo", []],
    ]);
    // No point on the stop, only its city: still no match.
    const unlocated = { d1: [stop("s", "d1", { title: "Ichiran", entry_type: "food", location_name: "Ichiran, Kyoto" })] };
    expect(merge({ recs: [tokyo], days, stopsByDayId: unlocated }).find((v) => v.key === "stop:s")?.rec).toBe(null);
    // The trip-close ✓ then creates the Kyoto place instead of marking the Tokyo one.
  });

  test("an expense naming Ichiran in Kyoto does not join the Tokyo one either", () => {
    const tokyo = rec("IchiTokyo", { name: "Ichiran", city: "טוקיו", latitude: 35.6595, longitude: 139.7005 });
    const days = [{ id: "d1", date: "2026-11-01", city: "קיוטו" }];
    const expenses = [{ id: "e1", expense_date: "2026-11-01", category: "food", location_name: "Ichiran, Kyoto" }];
    expect(merge({ recs: [tokyo], days, expenses }).map((v) => [v.key, v.rec?.id ?? null])).toEqual([["expense:e1", null]]);
  });
  test("different names stay separate", () => {
    const recs = [rec("Ueno", { name: "Ueno Park" })];
    const stopsByDayId = { d1: [stop("s", "d1", { title: "Ueno Zoo" })] };
    expect(merge({ recs, stopsByDayId }).map((v) => v.key)).toEqual(["stop:s"]);
  });
});

describe("review levels (certain / likely / far)", () => {
  const COUNTED = new Set(DAYS.map((d) => d.date));
  const levels = (over = {}, points = {}) => {
    const recs = over.recs ?? [];
    const visits = merge(over);
    const days = buildReviewDays({ visits, days: DAYS, pointsByDayId: points, recs });
    return splitReviewLevels(days, COUNTED);
  };
  const names = (list) => list.map((v) => v.name);

  test("certain: rating, review or a linked expense; likely: a plain stop; far: saved near the route", () => {
    const recs = [
      rec("Rated", { rating: 5 }),
      rec("Reviewed", { review: "  טעים  " }),
      rec("Paid"),
      rec("Plain"),
      rec("Blank", { review: "   " }),
      rec("Near", { latitude: 35.0, longitude: 135.0 }),
    ];
    const stopsByDayId = {
      d1: ["Rated", "Reviewed", "Paid", "Plain", "Blank"].map((id, i) => stop(`s${i}`, "d1", { linked_recommendation_id: id, display_order: i })),
      d2: [stop("Unknown spot", "d2")],
    };
    const expenses = [exp("e1", { linked_recommendation_id: "Paid" })];
    const [d1, d2] = levels({ recs, stopsByDayId, expenses }, { d2: [{ lat: 35.0005, lng: 135.0 }] });
    expect(names(d1.certain)).toEqual(["Rated", "Reviewed", "Paid"]);
    expect(names(d1.likely)).toEqual(["Plain", "Blank"]);
    expect(d1.far).toEqual([]);
    expect(names(d2.likely)).toEqual(["Unknown spot"]);
    expect(d2.far.map((n) => n.rec.name)).toEqual(["Near"]);
  });

  test("an expense that only names the place (no link) does not make it certain", () => {
    const stopsByDayId = { d1: [stop("Ramen Bar", "d1", { entry_type: "food" })] };
    const expenses = [exp("e1", { location_name: "Ramen Bar" })];
    const [d1] = levels({ stopsByDayId, expenses });
    expect(names(d1.certain)).toEqual([]);
    expect(names(d1.likely)).toEqual(["Ramen Bar"]);
  });

  test("a future (not counted) day: nothing is certain or likely", () => {
    const recs = [rec("Rated", { rating: 5 })];
    const stopsByDayId = { d3: [stop("s1", "d3", { linked_recommendation_id: "Rated" })] };
    expect(levels({ recs, stopsByDayId }).every((d) => d.certain.length + d.likely.length === 0)).toBe(true);
    const item = { rec: recs[0], visited: false, stops: [stop("s1", "d3")], expenses: [], date: "2026-11-09" };
    expect(classifyReviewLevel(item, COUNTED)).toBeNull();
    expect(classifyReviewLevel({ ...item, date: null }, COUNTED)).toBeNull();
    expect(classifyReviewLevel({ ...item, date: "2026-11-02" }, COUNTED)).toBe("certain");
  });

  test("a skipped recommendation has no level, and is not offered as far", () => {
    const recs = [rec("Skip", { status: "skipped", rating: 5, latitude: 35.0, longitude: 135.0 })];
    const stopsByDayId = { d1: [stop("s1", "d1", { linked_recommendation_id: "Skip" })] };
    const out = levels({ recs, stopsByDayId }, { d1: [{ lat: 35.0005, lng: 135.0 }] });
    expect(out.every((d) => d.certain.length + d.likely.length + d.far.length === 0)).toBe(true);
    expect(classifyReviewLevel({ rec: recs[0], visited: false, stops: [stop("s1", "d1")], expenses: [], date: "2026-11-01" }, COUNTED)).toBeNull();
  });

  test('"לא נספר" on this device: the stop and its expense leave every level', () => {
    const stopsByDayId = { d1: [stop("Hidden", "d1"), stop("Shown", "d1", { display_order: 1 })] };
    const expenses = [exp("e1", { location_name: "Hidden" })];
    const excluded = { stops: new Set(["Hidden"]), expenses: new Set(["e1"]) };
    const [d1] = levels({ stopsByDayId, expenses, excluded });
    expect(names(d1.likely)).toEqual(["Shown"]);
    expect(d1.certain).toEqual([]);
  });

  test("an already visited place has no level", () => {
    const recs = [rec("Done", { status: "visited", rating: 5, visited_at: "2026-11-01T09:00:00Z" })];
    const stopsByDayId = { d1: [stop("s1", "d1", { linked_recommendation_id: "Done" })] };
    expect(levels({ recs, stopsByDayId }).every((d) => d.certain.length + d.likely.length + d.far.length === 0)).toBe(true);
  });
});

describe("review count: required items only", () => {
  test("the count is certain + likely; the optional nearby places are not in it", () => {
    const recs = [rec("Rated", { rating: 5 }), rec("Near", { latitude: 35.0, longitude: 135.0 }), rec("Near2", { latitude: 35.0002, longitude: 135.0 })];
    const stopsByDayId = { d1: [stop("s1", "d1", { linked_recommendation_id: "Rated" }), stop("Plain", "d1", { display_order: 1 })] };
    const days = buildReviewDays({ visits: merge({ recs, stopsByDayId }), days: DAYS, pointsByDayId: { d1: [{ lat: 35.0005, lng: 135.0 }] }, recs });
    expect(requiredReviewCount(days)).toBe(2);
    expect(reviewCount(days)).toBe(4);
    const lv = splitReviewLevels(days, new Set(DAYS.map((d) => d.date)));
    expect(requiredReviewCount(days)).toBe(lv.reduce((n, l) => n + l.certain.length + l.likely.length, 0));
  });
});

describe("cash withdrawals are not places to review", () => {
  const cash = (id, over = {}) => exp(id, { category: "other", ...over });
  const required = (over = {}) =>
    requiredReviewCount(buildReviewDays({ visits: merge(over), days: DAYS, pointsByDayId: {}, recs: over.recs ?? [] }));

  test("heuristic: ATM / cash / withdraw (whole words) and Hebrew stems; food and attraction never", () => {
    const yes = [
      { location_name: "7-Eleven ATM" }, { location_name: "Cash" }, { description: "cash withdrawal" }, { description: "Withdraw at airport" },
      { location_name: "משיכת מזומן" }, { description: "משיכה מכספומט" }, { description: "כספומט" },
    ];
    for (const o of yes) expect(isCashWithdrawal({ category: "other", location_name: null, description: null, ...o })).toBe(true);
    for (const o of [{ location_name: "Matcha Cafe" }, { location_name: "Cashew Garden" }, { description: "ticket" }, { location_name: null }]) {
      expect(isCashWithdrawal({ category: "other", location_name: null, description: null, ...o })).toBe(false);
    }
    expect(isCashWithdrawal({ category: "food", location_name: "Cash Bar", description: null })).toBe(false);
    expect(isCashWithdrawal({ category: "attraction", location_name: "ATM Museum", description: null })).toBe(false);
  });

  test("an expense-only ATM place (no recommendation, no stop) is not pending and not counted", () => {
    const expenses = [cash("e1", { location_name: "Seven Bank ATM" }), cash("e2", { location_name: "Pocket money", description: "משיכה" }), exp("e3", { location_name: "Ichiran Ramen" })];
    expect(required({ expenses })).toBe(1);
    const levels = splitReviewLevels(buildReviewDays({ visits: merge({ expenses }), days: DAYS, pointsByDayId: {}, recs: [] }), new Set(DAYS.map((d) => d.date)));
    expect(levels[0].likely.map((v) => v.name)).toEqual(["Ichiran Ramen"]);
  });

  test("an ATM expense that is linked to a recommendation, or sits at a stop, stays", () => {
    const recs = [rec("Cash Corner")];
    const linked = [cash("e1", { location_name: "ATM", linked_recommendation_id: "Cash Corner" })];
    expect(required({ recs, expenses: linked })).toBe(1);
    const stopsByDayId = { d1: [stop("Seven ATM Shop", "d1")] };
    expect(required({ stopsByDayId, expenses: [cash("e2", { location_name: "Seven ATM Shop" })] })).toBe(1);
  });

  test("the review list still lists the day's other places", () => {
    const expenses = [cash("e1", { location_name: "ATM" })];
    const stopsByDayId = { d1: [stop("Temple", "d1")] };
    expect(required({ stopsByDayId, expenses })).toBe(1);
  });
});
