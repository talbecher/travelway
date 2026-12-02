// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { stopNavTarget, stopPoint, withReadLocations } from "./home-stop-location";
import { resolveDayLocation, stopReadLocation, nightHotelFor } from "./day-location";

const stop = (over = {}) => ({
  id: "s", entry_type: "attraction", title: "Eikandō — תאורת שלכת", location_name: "Eikando, Kyoto",
  latitude: null, longitude: null, google_maps_url: null, linked_recommendation_id: null, linked_hotel_id: null, ...over,
});
const rec = (id, name, lat, lng) => ({ id, name, city: "Kyoto", latitude: lat, longitude: lng, google_maps_url: null });
const eik = rec("eik", "Eikando", 35.0149, 135.7944);
const hotel = { id: "h", hotel_name: "Hotel Granvia Kyoto", city: "Kyoto", checkin_date: "2026-12-01", checkout_date: "2026-12-04", latitude: 34.985, longitude: 135.758, google_maps_url: null };

describe("withReadLocations", () => {
  test("name-only stop gets the single saved rec it names (Eikandō)", () => {
    const [e] = withReadLocations([stop()], { recs: [eik], hotels: [], date: "2026-12-02" });
    expect(stopPoint(e)).toEqual({ lat: 35.0149, lng: 135.7944 });
  });

  test("linked stop: trip-list rec, else the embedded row", () => {
    const linked = stop({ linked_recommendation_id: "eik", location_name: null, title: "x" });
    expect(stopPoint(withReadLocations([linked], { recs: [eik], hotels: [], date: null })[0])).toEqual({ lat: 35.0149, lng: 135.7944 });
    const embedded = { ...linked, recommendations: { latitude: 1, longitude: 2, google_maps_url: null } };
    expect(stopPoint(withReadLocations([embedded], { recs: [], hotels: [], date: null })[0])).toEqual({ lat: 1, lng: 2 });
  });

  test("hotel stop matching the night's hotel gets its point", () => {
    const h = stop({ entry_type: "hotel_checkin", title: "צ'ק-אין Hotel Granvia Kyoto", location_name: "Hotel Granvia Kyoto" });
    const [e] = withReadLocations([h], { recs: [], hotels: [hotel], date: "2026-12-02" });
    expect(stopPoint(e)).toEqual({ lat: 34.985, lng: 135.758 });
    // Outside the hotel's nights: no night hotel, no point.
    expect(stopPoint(withReadLocations([h], { recs: [], hotels: [hotel], date: "2026-12-05" })[0])).toBeNull();
  });

  test("own point always wins; nothing named → null", () => {
    const own = stop({ latitude: 1.5, longitude: 2.5 });
    expect(stopPoint(withReadLocations([own], { recs: [eik], hotels: [], date: null })[0])).toEqual({ lat: 1.5, lng: 2.5 });
    expect(stopPoint(withReadLocations([stop({ title: "Unknown place", location_name: "Nowhere" })], { recs: [eik], hotels: [], date: null })[0])).toBeNull();
  });

  test("same result as the day screen's stopReadLocation + resolveDayLocation", () => {
    const stops = [stop(), stop({ id: "b", title: "Nothing", location_name: null }), stop({ id: "c", latitude: 3, longitude: 4 })];
    const out = withReadLocations(stops, { recs: [eik], hotels: [hotel], date: "2026-12-02" });
    stops.forEach((s, i) => {
      const day = resolveDayLocation(s, stopReadLocation(s, { linkedRec: null, hotels: [hotel], nightHotel: nightHotelFor([hotel], "2026-12-02"), recs: [eik] }));
      expect(stopPoint(out[i])).toEqual(day);
    });
  });

  test("never writes: input rows unchanged", () => {
    const s = stop();
    withReadLocations([s], { recs: [eik], hotels: [], date: null });
    expect(s).not.toHaveProperty("linked_location");
  });
});

describe("stopNavTarget", () => {
  test("uses the resolved point, keeps the Maps link and title", () => {
    const [e] = withReadLocations([stop({ google_maps_url: "https://maps.google.com/?q=x" })], { recs: [eik], hotels: [], date: null });
    expect(stopNavTarget(e, "Eikando")).toEqual({ title: "Eikando", latitude: 35.0149, longitude: 135.7944, google_maps_url: "https://maps.google.com/?q=x" });
    expect(stopNavTarget(stop(), "t")).toEqual({ title: "t", latitude: null, longitude: null, google_maps_url: null });
  });
});
