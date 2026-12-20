// @ts-nocheck -- run with `bun test`
import { describe, expect, test } from "bun:test";
import {
  cityByDateFor, cityByDateFromHotels, cityByDateFromNights, citiesError, hotelInsertRows, hotelsError, tripNights,
} from "./trip-lodging";
import { createTrip, dayRows } from "./trip-create";
import { WIZARD_DEFAULTS, stepError, toCreateInput } from "./trip-wizard";

// 30.3–5.4.2027: 7 days, 6 nights.
const S = "2027-03-30";
const E = "2027-04-05";
const H = (key, name, city, checkin, checkout) => ({ key, name, city, checkin, checkout, address: "", mapsUrl: "", lat: null, lng: null });

describe("cities by nights", () => {
  test("in order from the first day; the last day keeps the last city", () => {
    expect(tripNights(S, E)).toBe(6);
    expect(cityByDateFromNights(S, E, [{ city: " טוקיו ", nights: 3 }, { city: "קיוטו", nights: 3 }])).toEqual({
      "2027-03-30": "טוקיו", "2027-03-31": "טוקיו", "2027-04-01": "טוקיו",
      "2027-04-02": "קיוטו", "2027-04-03": "קיוטו", "2027-04-04": "קיוטו",
      "2027-04-05": "קיוטו",
    });
  });
  test("fewer nights than the trip: the rest stays empty", () => {
    const m = cityByDateFromNights(S, E, [{ city: "טוקיו", nights: 2 }]);
    expect(m["2027-03-31"]).toBe("טוקיו");
    expect(m["2027-04-01"]).toBe(null);
    expect(m[E]).toBe(null);
  });
  test("checks: name, at least one night, not more nights than the trip", () => {
    expect(citiesError([{ city: "", nights: 2 }], S, E)).toBe("חסר שם לעיר");
    expect(citiesError([{ city: "טוקיו", nights: 0 }], S, E)).toContain("לפחות 1");
    expect(citiesError([{ city: "טוקיו", nights: 4 }, { city: "קיוטו", nights: 3 }], S, E)).toBe("סך הלילות (7) גדול ממספר הלילות בטיול (6)");
    expect(citiesError([{ city: "טוקיו", nights: 6 }], S, E)).toBe(null);
    expect(citiesError([], S, E)).toBe(null);
  });
});

describe("hotels", () => {
  test("each hotel's nights take its city; a gap stays empty", () => {
    const m = cityByDateFromHotels(S, E, [H("a", "A", "טוקיו", S, "2027-04-01"), H("b", "B", "קיוטו", "2027-04-02", E)]);
    expect(m["2027-03-31"]).toBe("טוקיו");
    expect(m["2027-04-01"]).toBe(null); // checkout day of A, no hotel that night
    expect(m["2027-04-04"]).toBe("קיוטו");
    expect(m[E]).toBe("קיוטו"); // last day: previous night's city
  });
  test("overlapping hotels are refused, back-to-back are fine", () => {
    expect(hotelsError([H("a", "Shinjuku Inn", "טוקיו", S, "2027-04-02"), H("b", "Kyoto Stay", "קיוטו", "2027-04-01", E)], S, E))
      .toBe("Shinjuku Inn ו-Kyoto Stay חופפים בתאריכים");
    expect(hotelsError([H("a", "A", "טוקיו", S, "2027-04-02"), H("b", "B", "קיוטו", "2027-04-02", E)], S, E)).toBe(null);
  });
  test("missing fields and dates outside the trip", () => {
    expect(hotelsError([H("a", "", "טוקיו", S, E)], S, E)).toBe("חסר שם למלון");
    expect(hotelsError([H("a", "A", " ", S, E)], S, E)).toContain("חסרה עיר");
    expect(hotelsError([H("a", "A", "טוקיו", "", E)], S, E)).toContain("חסרים תאריכים");
    expect(hotelsError([H("a", "A", "טוקיו", E, S)], S, E)).toContain("אחרי תאריך ההגעה");
    expect(hotelsError([H("a", "A", "טוקיו", "2027-03-29", E)], S, E)).toContain("מחוץ לטיול");
  });
  test("rows match HotelForm's payload for a new hotel without a price", () => {
    const [row] = hotelInsertRows("t1", [{ ...H("a", " A ", "טוקיו", S, E), mapsUrl: "https://maps", lat: 1, lng: 2, photoUrl: "p" }]);
    expect(row).toEqual({
      trip_id: "t1", hotel_name: "A", type: "hotel", city: "טוקיו", address: null, checkin_date: S, checkout_date: E,
      price_per_night_ils: null, total_cost_ils: 0, cancellation_deadline: null, booking_platform: null,
      confirmation_url: null, notes: null, google_maps_url: "https://maps", latitude: 1, longitude: 2, photo_url: "p",
    });
  });
});

describe("skipping every optional screen", () => {
  const v = { ...WIZARD_DEFAULTS, countryCode: "JP", startDate: S, endDate: E, currency: "JPY", title: "יפן 2027" };
  test("screens 3 and 4 pass with nothing filled", () => {
    expect(stepError(3, v)).toBe(null);
    expect(stepError(4, v)).toBe(null);
  });
  test("no lodging: no city labels and no hotels, days as before", async () => {
    expect(cityByDateFor("", S, E, [], [])).toEqual({});
    expect(dayRows("t", "v", S, E, cityByDateFor("", S, E, [], [])).every((d) => d.city_label === null)).toBe(true);
    const calls = [];
    const db = {
      auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
      from: (table) => ({
        insert: (row) => {
          calls.push({ table, row });
          const res = { data: { id: table === "trips" ? "t1" : "v1" }, error: null };
          return { select: () => ({ single: async () => res }), then: (r) => r(res) };
        },
      }),
    };
    await createTrip(db, toCreateInput(v), { cityByDate: cityByDateFor("", S, E, [], []) });
    expect(calls.map((c) => c.table)).toEqual(["trips", "itinerary_versions", "itinerary_days", "settings"]);
    expect(calls[0].row).toMatchObject({ travel_pace: "balanced", travel_interests: [], food_budget: "medium", travel_notes: null });
    expect(calls[2].row.every((d) => d.city_label === null)).toBe(true);
  });
});
