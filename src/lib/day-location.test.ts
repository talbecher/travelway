// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { explicitMapsCoordinates, resolveDayLocation } from "./day-location";

const point = { lat: 35.711, lng: 139.796 };
const url = "https://www.google.com/maps/search/?api=1&query=35.711,139.796";

describe("day location resolution", () => {
  test("stored valid stop coordinates win over its URL and linked recommendation", () => {
    expect(resolveDayLocation({ latitude: "35", longitude: "139", google_maps_url: url }, { latitude: 36, longitude: 140 })).toEqual({ lat: 35, lng: 139 });
  });
  test("coordinate-only search URL works without a Place ID or stop columns", () => {
    expect(resolveDayLocation({ google_maps_url: url })).toEqual(point);
    expect(explicitMapsCoordinates(url.replace(",", "%2C"))).toEqual(point);
  });
  test("explicit stop URL precedes linked coordinates", () => {
    expect(resolveDayLocation({ google_maps_url: url }, { latitude: 36, longitude: 140 })).toEqual(point);
  });
  test("linked recommendation coordinates then explicit URL are fallbacks", () => {
    expect(resolveDayLocation({}, { latitude: 35.711, longitude: 139.796 })).toEqual(point);
    expect(resolveDayLocation({}, { google_maps_url: url })).toEqual(point);
  });
  test("range and malformed coordinate validation allows zero and boundaries", () => {
    for (const latitude of [91, Infinity, NaN, "", " ", "35junk", "0x23"]) expect(resolveDayLocation({ latitude, longitude: 139 })).toBeNull();
    expect(resolveDayLocation({ latitude: 35, longitude: 181 })).toBeNull();
    expect(resolveDayLocation({ latitude: 90, longitude: -180 })).toEqual({ lat: 90, lng: -180 });
    expect(resolveDayLocation({ latitude: 0, longitude: 0 })).toBeNull();
    expect(resolveDayLocation({ latitude: 0, longitude: 139 })).toEqual({ lat: 0, lng: 139 });
    expect(resolveDayLocation({ latitude: 91, longitude: 139, google_maps_url: url })).toEqual(point);
  });
  test("never uses viewport, text, short links or bare coordinates", () => {
    for (const input of ["https://www.google.com/maps/place/Gate/@35.711,139.796,16z", "https://www.google.com/maps?ll=35.711,139.796", "https://www.google.com/maps?center=35.711,139.796", "https://www.google.com/maps?q=Kaminarimon", "https://maps.app.goo.gl/example", "35.711,139.796"]) expect(explicitMapsCoordinates(input)).toBeNull();
  });
  test("rejects untrusted, malformed and ambiguous URLs", () => {
    for (const input of [url.replace("www.google.com", "evil.example"), url.replace("www.google.com", "www.google.com.evil.example"), url.replace("www.google.com", "user@www.google.com"), url.replace("https:", "javascript:"), url + "junk", url + "%ZZ", url + "&query=35,139", url + "&q=36,140", url.replace("35.711", "91"), url.replace("139.796", "181"), url.replace("/maps/search/", "/other/")]) expect(explicitMapsCoordinates(input)).toBeNull();
  });
  test("explicit canonical place coordinates do not use the preceding viewport", () => {
    expect(explicitMapsCoordinates("https://www.google.com/maps/place/Gate/@1,2,16z/data=!3d35.711!4d139.796!16sabc")).toEqual(point);
    expect(explicitMapsCoordinates("https://www.google.com/maps/place/Gate/data=!3d35.711!4d139.796junk")).toBeNull();
  });
  test("resolution never mutates its input", () => {
    const stop = Object.freeze({ latitude: null, longitude: null, google_maps_url: url });
    expect(resolveDayLocation(stop)).toEqual(point);
    expect(stop.latitude).toBeNull();
  });
});
import { dayEndpoint, endpointDirectionsUrl } from "./day-location";
describe("arrival endpoints", () => {
  test("coords without Place ID are usable", () => {
    expect(dayEndpoint({ latitude: 35.688, longitude: 139.718 })).toEqual({ kind: "coords", lat: 35.688, lng: 139.718, query: "35.688,139.718" });
  });
  test("supported saved Maps URL", () => {
    expect(dayEndpoint({ google_maps_url: "https://www.google.com/maps/search/?api=1&query=35.5,138.77" })?.kind).toBe("coords");
  });
  test("text-only place name falls back to text directions", () => {
    expect(dayEndpoint({ location_name: " Kawaguchiko Station " })).toEqual({ kind: "text", query: "Kawaguchiko Station" });
  });
  test("truly missing location and notes", () => {
    expect(dayEndpoint({})).toBeNull();
    expect(dayEndpoint({ entry_type: "note", location_name: "x" })).toBeNull();
  });
  test("origin/destination order and travel modes", () => {
    const a = dayEndpoint({ latitude: 35.688, longitude: 139.718 });
    const b = dayEndpoint({ location_name: "Kawaguchiko Station" });
    if (!a || !b) throw new Error("Missing endpoints");
    for (const mode of ["walking", "transit", "driving", "bicycling"]) {
      const u = new URL(endpointDirectionsUrl(a, b, mode));
      expect(u.searchParams.get("origin")).toBe("35.688,139.718");
      expect(u.searchParams.get("destination")).toBe("Kawaguchiko Station");
      expect(u.searchParams.get("travelmode")).toBe(mode);
    }
  });
});

import { locationDistanceKm } from "./day-location";
describe("Nearby uses actual validated locations", () => {
  test("null never becomes zero; finite/range validation", () => {
    const origin = { latitude: 35, longitude: 139 };
    for (const destination of [{ latitude: null, longitude: null }, { latitude: 91, longitude: 139 }, { latitude: Infinity, longitude: 139 }, { latitude: " ", longitude: 139 }]) {
      expect(locationDistanceKm(origin, destination)).toBeNull();
    }
    expect(locationDistanceKm({ latitude: 0, longitude: 139 }, { latitude: 0, longitude: 140 })).toBeCloseTo(111.195, 2);
  });
  test("known positions sort by real distance; missing stays last", () => {
    const origin = { latitude: 35, longitude: 139 };
    const places = [{ id: "missing" }, { id: "far", latitude: 35.02, longitude: 139 }, { id: "near", latitude: 35.001, longitude: 139 }];
    places.sort((a,b) => (locationDistanceKm(origin,a) ?? Infinity) - (locationDistanceKm(origin,b) ?? Infinity));
    expect(places.map(p=>p.id)).toEqual(["near", "far", "missing"]);
  });
});

import { nightHotelFor, stopHotelLocation, textMatchesHotel } from "./day-location";
describe("hotel location fallback for day stops", () => {
  const hotel = { id: "h1", hotel_name: "Sotetsu Fresa Inn Kyoto Shijo Muromachi", city: "Kyoto", checkin_date: "2026-11-30", checkout_date: "2026-12-04", latitude: 35.0037, longitude: 135.7585 };
  const other = { id: "h2", hotel_name: "Hotel Tokyo Bay", city: "Tokyo", checkin_date: "2026-11-20", checkout_date: "2026-11-30", latitude: 35.6, longitude: 139.8 };
  const hotels = [other, hotel];
  const night = nightHotelFor(hotels, "2026-12-02");

  test("night hotel covers checkin <= date < checkout; ambiguous or missing is null", () => {
    expect(night?.id).toBe("h1");
    expect(nightHotelFor(hotels, "2026-12-04")).toBeNull();
    expect(nightHotelFor(hotels, "2026-11-30")?.id).toBe("h1");
    expect(nightHotelFor([hotel, { ...other, checkin_date: "2026-12-01", checkout_date: "2026-12-03" }], "2026-12-02")).toBeNull();
    expect(nightHotelFor(hotels, null)).toBeNull();
  });

  test("name signature matching ignores city and lodging words, rejects partial area overlap", () => {
    expect(textMatchesHotel("Kyoto Shijo Muromachi, Kyoto", hotel)).toBe(true);
    expect(textMatchesHotel("sotetsu fresa inn kyoto-shijo muromachi", hotel)).toBe(true);
    expect(textMatchesHotel("Okazaki / Shijo, Kyoto", hotel)).toBe(false);
    expect(textMatchesHotel("Kyoto", hotel)).toBe(false);
    expect(textMatchesHotel("Shijo", hotel)).toBe(false);
    expect(textMatchesHotel("חזרה למלון ומנוחה", hotel)).toBe(false);
    expect(textMatchesHotel("", hotel)).toBe(false);
  });

  test("note returning to tonight's hotel by place name gets the hotel's coordinates", () => {
    const note = { entry_type: "note", title: "חזרה למלון ומנוחה", location_name: "Kyoto Shijo Muromachi, Kyoto", latitude: null, longitude: null, google_maps_url: null, linked_hotel_id: null, linked_recommendation_id: null };
    const linked = stopHotelLocation(note, hotels, night);
    expect(linked?.id).toBe("h1");
    expect(dayEndpoint(note, linked)).toEqual({ kind: "coords", lat: 35.0037, lng: 135.7585, query: "35.0037,135.7585" });
  });

  test("explicit linked hotel wins, even on another night", () => {
    expect(stopHotelLocation({ linked_hotel_id: "h2", location_name: "Kyoto Shijo Muromachi" }, hotels, night)?.id).toBe("h2");
  });

  test("stop with its own location or a linked recommendation keeps it", () => {
    expect(stopHotelLocation({ location_name: "Kyoto Shijo Muromachi", latitude: 35.1, longitude: 135.7 }, hotels, night)).toBeNull();
    expect(stopHotelLocation({ location_name: "Kyoto Shijo Muromachi", linked_recommendation_id: "r1" }, hotels, night)).toBeNull();
  });

  test("text-only stops that do not match are never geocoded", () => {
    const dinner = { entry_type: "food", title: "ארוחת ערב רגועה וחזרה למלון", location_name: "Okazaki / Shijo, Kyoto" };
    expect(stopHotelLocation(dinner, hotels, night)).toBeNull();
    expect(dayEndpoint(dinner, null)).toEqual({ kind: "text", query: "Okazaki / Shijo, Kyoto" });
    const note = { entry_type: "note", location_name: "Okazaki / Shijo, Kyoto" };
    expect(stopHotelLocation(note, hotels, night)).toBeNull();
    expect(dayEndpoint(note, null)).toBeNull();
    expect(stopHotelLocation({ location_name: "Kyoto Shijo Muromachi" }, hotels, null)).toBeNull();
  });

  test("a note with real coordinates (e.g. after 'update location') joins the route", () => {
    expect(dayEndpoint({ entry_type: "note", latitude: 35, longitude: 135.7 })?.kind).toBe("coords");
  });
});
