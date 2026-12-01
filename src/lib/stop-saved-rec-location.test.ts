// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { placeNameSignature, resolveDayLocation, stopReadLocation, stopSavedRecLocation } from "./day-location";

const rec = (id: string, name: string, city: string | null, lat: number | null, lng: number | null) => ({
  id, name, city, latitude: lat, longitude: lng, google_maps_url: null,
});
const eikando = rec("eik", "Eikandō (Zenrin-ji)", "Kyoto", 35.0149, 135.7944);
const stop = (over: Record<string, unknown> = {}) => ({
  entry_type: "attraction",
  title: "Eikandō (Zenrin-ji) — תאורת שלכת לילית",
  location_name: "Eikando Zenrin-ji, Kyoto",
  latitude: null,
  longitude: null,
  google_maps_url: null,
  linked_recommendation_id: null,
  linked_hotel_id: null,
  ...over,
});

describe("placeNameSignature", () => {
  test("macrons, punctuation and generic words", () => {
    expect(placeNameSignature("Eikandō (Zenrin-ji)")).toEqual(["eikando", "zenrin"]);
    expect(placeNameSignature("Kyoto Station", ["kyoto"])).toEqual([]);
    expect(placeNameSignature("Temple")).toEqual([]);
  });
});

describe("stopSavedRecLocation", () => {
  test("Eikando Zenrin-ji, Kyoto ↔ Eikandō (Zenrin-ji)", () => {
    const hit = stopSavedRecLocation(stop(), [eikando, rec("x", "Kinkaku-ji", "Kyoto", 35.03, 135.72)]);
    expect(hit?.id).toBe("eik");
    expect(resolveDayLocation(stop(), hit)).toEqual({ lat: 35.0149, lng: 135.7944 });
  });

  test("reverse direction: the stop's short name is inside the saved name", () => {
    expect(stopSavedRecLocation(stop({ title: "Eikando", location_name: null }), [eikando])?.id).toBe("eik");
  });

  test("two different located matches → none", () => {
    const other = rec("eik2", "Eikando Zenrin-ji Garden", "Kyoto", 35.02, 135.8);
    expect(stopSavedRecLocation(stop(), [eikando, other])).toBeNull();
  });

  test("duplicates at identical coordinates count as one", () => {
    const dup = rec("eik-dup", "Eikando", "Kyoto", 35.0149, 135.7944);
    expect(stopSavedRecLocation(stop(), [eikando, dup])?.id).toBeDefined();
  });

  test("different city → none", () => {
    expect(stopSavedRecLocation(stop(), [rec("o", "Eikandō (Zenrin-ji)", "Osaka", 34.7, 135.5)])).toBeNull();
  });

  test("city unknown on one side does not block", () => {
    expect(stopSavedRecLocation(stop({ location_name: "Eikando Zenrin-ji" }), [rec("o", "Eikandō", "Osaka", 34.7, 135.5)])?.id).toBe("o");
    expect(stopSavedRecLocation(stop(), [rec("n", "Eikandō", null, 35.0149, 135.7944)])?.id).toBe("n");
  });

  test("generic names never match", () => {
    const generic = [rec("g1", "Temple", "Kyoto", 35, 135.7), rec("g2", "Kyoto Station", "Kyoto", 34.98, 135.75)];
    expect(stopSavedRecLocation(stop({ title: "Temple visit", location_name: "Kyoto Station, Kyoto" }), generic)).toBeNull();
    expect(stopSavedRecLocation(stop({ title: "Ramen dinner", location_name: null }), [rec("r", "Ichiran Ramen", "Kyoto", 35, 135.76)])).toBeNull();
  });

  test("never for own point, linked rec/hotel, flights, or unlocated recs", () => {
    expect(stopSavedRecLocation(stop({ latitude: 35.1, longitude: 135.1 }), [eikando])).toBeNull();
    expect(stopSavedRecLocation(stop({ linked_recommendation_id: "r" }), [eikando])).toBeNull();
    expect(stopSavedRecLocation(stop({ linked_hotel_id: "h" }), [eikando])).toBeNull();
    expect(stopSavedRecLocation(stop({ entry_type: "flight" }), [eikando])).toBeNull();
    expect(stopSavedRecLocation(stop(), [rec("u", "Eikandō", "Kyoto", null, null)])).toBeNull();
  });
});

describe("stopSavedRecLocation: transport and notes match by place name only", () => {
  const transport = (over: Record<string, unknown> = {}) =>
    stop({ entry_type: "transport", title: "מעבר ל-Eikandō לקראת תאורת הערב", ...over });

  test("transport with location_name 'Eikando Zenrin-ji, Kyoto' matches", () => {
    expect(stopSavedRecLocation(transport(), [eikando])?.id).toBe("eik");
  });

  test("note with a matching location_name matches too", () => {
    expect(stopSavedRecLocation(transport({ entry_type: "note" }), [eikando])?.id).toBe("eik");
  });

  test("transport with empty location_name and title 'מעבר ל-Eikandō' does not match", () => {
    expect(stopSavedRecLocation(transport({ location_name: null, title: "מעבר ל-Eikandō" }), [eikando])).toBeNull();
    expect(stopSavedRecLocation(transport({ location_name: "", title: "Eikandō" }), [eikando])).toBeNull();
  });

  test("the title never helps: only the place name before the comma counts", () => {
    // Place name names another place; the title naming Eikandō must not pull Eikandō in.
    expect(stopSavedRecLocation(transport({ location_name: "Keage Station, Kyoto", title: "Eikandō" }), [eikando])).toBeNull();
    // A suffix part is not a place name: "Kyoto Station, Eikando" never matches Eikandō by its suffix.
    expect(stopSavedRecLocation(transport({ location_name: "Kyoto Station, Eikando" }), [eikando])).toBeNull();
  });

  test("same rules otherwise: different city or two matches → none", () => {
    expect(stopSavedRecLocation(transport(), [rec("o", "Eikandō (Zenrin-ji)", "Osaka", 34.7, 135.5)])).toBeNull();
    expect(stopSavedRecLocation(transport(), [eikando, rec("e2", "Eikando Zenrin-ji Garden", "Kyoto", 35.02, 135.8)])).toBeNull();
  });

  test("note naming a hotel that is not tonight's, with no matching recommendation → none", () => {
    const tonight = { id: "h1", hotel_name: "Hotel Okura Kyoto", city: "Kyoto", checkin_date: "2026-11-20", checkout_date: "2026-11-22", latitude: 35.01, longitude: 135.77 };
    const other = { id: "h2", hotel_name: "Hotel Granvia Osaka", city: "Osaka", checkin_date: "2026-11-22", checkout_date: "2026-11-24", latitude: 34.7, longitude: 135.49 };
    const note = stop({ entry_type: "note", title: "צ'ק-אין מחר", location_name: "Hotel Granvia Osaka, Osaka" });
    expect(stopSavedRecLocation(note, [eikando])).toBeNull();
    expect(stopReadLocation(note, { hotels: [tonight, other], nightHotel: tonight, recs: [eikando] })).toBeNull();
  });
});

describe("stopReadLocation priority", () => {
  const hotel = { id: "h", hotel_name: "Hotel Okura Kyoto", city: "Kyoto", checkin_date: "2026-11-20", checkout_date: "2026-11-22", latitude: 35.01, longitude: 135.77 };
  test("linked rec wins, then hotels, then a saved-rec match", () => {
    const linked = { latitude: 1, longitude: 2 };
    expect(stopReadLocation(stop({ linked_recommendation_id: "r" }), { linkedRec: linked, hotels: [hotel], nightHotel: hotel, recs: [eikando] })).toBe(linked);
    expect(stopReadLocation(stop({ entry_type: "hotel_checkin", title: "Hotel Okura Kyoto", location_name: null }), { hotels: [hotel], nightHotel: hotel, recs: [eikando] })).toBe(hotel);
    expect(stopReadLocation(stop(), { hotels: [hotel], nightHotel: hotel, recs: [eikando] })).toBe(eikando);
  });
});
