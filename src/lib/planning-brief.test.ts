// @ts-nocheck -- run with `bun test`
import { describe, expect, test } from "bun:test";
import { briefStats, cityForDay, generatePlanningBrief, INITIAL_PLAN_MESSAGE, isMostlyEmpty, travelerProfileLines } from "./planning-brief";
import { resolveSavedPlace, savedPlaceLocation, savedPlaceMap } from "./saved-place-link";
import { parseAIResponse } from "./ai-import";

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";

const hotels = [
  { name: "Hotel Gracery", city: "Tokyo", checkin_date: "2027-04-01", checkout_date: "2027-04-04" },
  { name: "Kyoto Inn", city: "Kyoto", checkin_date: "2027-04-04", checkout_date: "2027-04-06" },
];
const days = [
  { day_number: 1, date: "2027-04-01", city_label: null },
  { day_number: 2, date: "2027-04-02", city_label: "" },
  { day_number: 3, date: "2027-04-03", city_label: "Nikko" },
  { day_number: 4, date: "2027-04-04", city_label: null },
  { day_number: 5, date: "2027-04-05", city_label: null },
  { day_number: 6, date: "2027-04-06", city_label: null },
];
const input = {
  trip: { destination: "יפן", start_date: "2027-04-01", end_date: "2027-04-06", num_travelers: 2, travel_pace: "relaxed", travel_interests: ["food"], food_budget: "budget", travel_notes: "ילד בן 5" },
  days,
  entries: [
    { date: "2027-04-01", entry_type: "flight", title: "LY91 נחיתה בנריטה", time_of_day: "15:30" },
    { date: "2027-04-01", entry_type: "hotel_checkin", title: "צ'ק-אין Gracery", time_of_day: "18:00" },
    { date: "2027-04-06", entry_type: "flight", title: "LY92 המראה מקנסאי", time_of_day: "11:00" },
  ],
  hotels,
  places: [
    { id: P1, name: "Senso-ji", type: "attraction", city: "Tokyo", latitude: 35.7148, longitude: 139.7967 },
    { id: P2, name: "Fushimi Inari", type: "attraction", city: "Kyoto", latitude: null, longitude: null },
  ],
};

describe("city of a day", () => {
  test("city_label wins; empty label falls back to the hotel of that night", () => {
    expect(cityForDay(days[2], hotels)).toBe("Nikko");
    expect(cityForDay(days[0], hotels)).toBe("Tokyo");
    expect(cityForDay(days[1], hotels)).toBe("Tokyo");
  });
  test("check-in ≤ date < check-out: the check-out day belongs to the next hotel", () => {
    expect(cityForDay(days[3], hotels)).toBe("Kyoto"); // Tokyo check-out day, Kyoto check-in
    expect(cityForDay(days[4], hotels)).toBe("Kyoto");
    expect(cityForDay(days[5], hotels)).toBe(null); // last day, no hotel that night
  });
});

describe("the brief", () => {
  const mcp = generatePlanningBrief(input, "mcp");
  test("days with dates and cities, fixed vs empty", () => {
    expect(mcp).toContain("- יום 1 | 2027-04-01 | Tokyo | קבוע");
    expect(mcp).toContain("- יום 2 | 2027-04-02 | Tokyo | ריק");
    expect(mcp).toContain("- יום 3 | 2027-04-03 | Nikko | ריק");
    expect(mcp).toContain("- יום 6 | 2027-04-06 | עיר לא ידועה | קבוע");
  });
  test("hotels and flights (landing on day 1, take-off on the last day)", () => {
    expect(mcp).toContain("- Hotel Gracery | Tokyo | 2027-04-01 → 2027-04-04");
    expect(mcp).toContain("- נחיתה | יום 1 (2027-04-01) 15:30 | LY91 נחיתה בנריטה");
    expect(mcp).toContain("- המראה | יום 6 (2027-04-06) 11:00 | LY92 המראה מקנסאי");
  });
  test("traveler profile from the shared helper", () => {
    for (const l of travelerProfileLines(input.trip)) if (l) expect(mcp).toContain(l);
    expect(mcp).toContain("- הערות: ילד בן 5");
  });
  test("fixed days listed with their content, and the rule", () => {
    expect(mcp).toContain("📌 ימים קבועים — אל תחליף אותם, תכנן סביבם:");
    expect(mcp).toContain("- יום 1 (2027-04-01): 15:30 LY91 נחיתה בנריטה; 18:00 צ'ק-אין Gracery");
  });
  test("saved places by city with ids and coordinates when known", () => {
    expect(mcp).toMatch(/Kyoto:\n- \[22222222-2222-4222-8222-222222222222\] Fushimi Inari \(attraction\) \| אין קואורדינטות/);
    expect(mcp).toMatch(/Tokyo:\n- \[11111111-1111-4111-8111-111111111111\] Senso-ji \(attraction\) \| 35\.7148,139\.7967/);
  });
  test("instructions", () => {
    expect(mcp).toContain("שבץ קודם את המקומות השמורים, באזור המלון של אותו לילה ובסדר גאוגרפי.");
    expect(mcp).toContain("אל תמציא קואורדינטות.");
    expect(mcp).toContain("אם חסר מידע חיוני (ערים, סדר, מלונות), שאל עד 5 שאלות לפני שאתה מתכנן.");
    expect(mcp).toContain("propose_day_plan");
    expect(mcp).toContain("source_saved_place_id");
    expect(mcp).not.toContain("```json");
  });
  test("paste mode adds the import format with saved_place_id, not the MCP tools", () => {
    const paste = generatePlanningBrief(input, "paste");
    expect(paste).toContain("```json");
    expect(paste).toContain('"saved_place_id"');
    expect(paste).not.toContain("propose_day_plan");
  });
  test("no hotels, no places, no entries", () => {
    const b = generatePlanningBrief({ trip: {}, days: days.slice(0, 2), entries: [], hotels: [], places: [] }, "mcp");
    expect(b).toContain("(לא הוזנו מלונות)");
    expect(b).toContain("(אין מקומות שמורים)");
    expect(b).not.toContain("📌 ימים קבועים");
    expect(b).not.toContain("✈️");
  });
  test("counts only (very large trip): days still marked fixed", () => {
    const b = generatePlanningBrief({ ...input, entries: [], entryCountByDate: { "2027-04-02": 3 } }, "mcp");
    expect(b).toContain("- יום 2 | 2027-04-02 | Tokyo | קבוע");
    expect(b).toContain("- יום 2 (2027-04-02): 3 רשומות");
  });
});

describe("batches over the 20 pending proposals", () => {
  const long = (n) => ({
    trip: {}, hotels: [], places: [], entries: [],
    days: Array.from({ length: n }, (_, i) => ({ day_number: i + 1, date: `2027-05-${String(i + 1).padStart(2, "0")}`, city_label: "Rome" })),
  });
  test("20 empty days: no batch note", () => {
    expect(briefStats(long(20)).batched).toBe(false);
    expect(generatePlanningBrief(long(20), "mcp")).not.toContain("מנה");
  });
  test("21 empty days: send in batches and ask to approve between them", () => {
    expect(briefStats(long(21))).toMatchObject({ totalDays: 21, emptyDays: 21, batched: true });
    expect(generatePlanningBrief(long(21), "mcp")).toContain("שלח מנה של עד 15 ימים, בקש מהמשתמש לאשר אותם באפליקציה, ורק אז שלח את המנה הבאה.");
  });
});

describe("the itinerary card", () => {
  test("shows when more than half of the days are empty", () => {
    expect(isMostlyEmpty(["a", "b", "c"], { a: 2 })).toBe(true);
    expect(isMostlyEmpty(["a", "b"], { a: 1 })).toBe(false);
    expect(isMostlyEmpty([], {})).toBe(false);
    expect(INITIAL_PLAN_MESSAGE).toBe("תבנה לי מסלול ראשוני לטיול שלי ב-TravelWay");
  });
});

describe("saved_place_id in the paste flow", () => {
  const places = savedPlaceMap([
    { id: P1, name: "Senso-ji", city: "Tokyo", latitude: 35.7148, longitude: 139.7967, google_maps_url: "https://maps.google.com/?q=35.7148,139.7967" },
    { id: P2, name: "Fushimi Inari", city: "Kyoto", latitude: null, longitude: null, google_maps_url: null },
  ]);
  test("parsed only when it is a UUID", () => {
    const r = parseAIResponse(JSON.stringify({ itinerary: [{ day_number: 1, entries: [
      { title: "Senso-ji", entry_type: "attraction", saved_place_id: P1.toUpperCase() },
      { title: "x", entry_type: "food", saved_place_id: "abc" },
      { title: "y", entry_type: "food" },
    ] }] }), [1]);
    expect(r.entries.map((e) => e.saved_place_id)).toEqual([P1, undefined, undefined]);
  });
  test("valid: id of this trip and the stop names the place", () => {
    const rec = resolveSavedPlace({ title: "ביקור במקדש", location_name: "Senso-ji, Tokyo", saved_place_id: P1 }, places);
    expect(rec?.id).toBe(P1);
    expect(savedPlaceLocation(rec)).toEqual({ latitude: 35.7148, longitude: 139.7967, google_maps_url: "https://maps.google.com/?q=35.7148,139.7967" });
  });
  test("invalid: unknown id (not this trip), malformed id, or a stop that names another place", () => {
    expect(resolveSavedPlace({ title: "Senso-ji", location_name: null, saved_place_id: "33333333-3333-4333-8333-333333333333" }, places)).toBe(null);
    expect(resolveSavedPlace({ title: "Senso-ji", location_name: null, saved_place_id: "not-a-uuid" }, places)).toBe(null);
    expect(resolveSavedPlace({ title: "Tokyo Tower", location_name: "Tokyo Tower, Tokyo", saved_place_id: P1 }, places)).toBe(null);
    expect(resolveSavedPlace({ title: "Senso-ji", location_name: null, saved_place_id: null }, places)).toBe(null);
  });
  test("a saved place without coordinates gives none (never the AI's)", () => {
    const rec = resolveSavedPlace({ title: "Fushimi Inari", location_name: null, saved_place_id: P2 }, places);
    expect(savedPlaceLocation(rec)).toEqual({ latitude: null, longitude: null, google_maps_url: null });
  });
});
