// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { formHasLocation, locationSaveRule, storedHadLocation } from "./entry-location-rule";

describe("formHasLocation", () => {
  test("a resolved point, a Maps link or a located linked recommendation", () => {
    expect(formHasLocation({ point: { lat: 1, lng: 2 } })).toBe(true);
    expect(formHasLocation({ mapsUrl: "https://maps.app.goo.gl/x" })).toBe(true);
    expect(formHasLocation({ linked: { latitude: 35.6, longitude: 139.7 } })).toBe(true);
  });
  test("nothing, a blank link, or a linked recommendation without a location", () => {
    expect(formHasLocation({})).toBe(false);
    expect(formHasLocation({ point: null, mapsUrl: "  ", linked: null })).toBe(false);
    expect(formHasLocation({ linked: { latitude: null, longitude: null } })).toBe(false);
  });
});

describe("storedHadLocation", () => {
  test("own point, own link, linked recommendation", () => {
    expect(storedHadLocation({ latitude: 1, longitude: 2 })).toBe(true);
    expect(storedHadLocation({ google_maps_url: "https://maps.app.goo.gl/x" })).toBe(true);
    expect(storedHadLocation({}, { latitude: 35.6, longitude: 139.7 })).toBe(true);
  });
  test("only a place name: no", () => {
    expect(storedHadLocation({ location_name: "Shinjuku" })).toBe(false);
  });
});

describe("locationSaveRule", () => {
  test("adding a place without a location asks to save it as a note", () => {
    for (const entryType of ["attraction", "food", "hotel_checkin"]) {
      expect(locationSaveRule({ entryType, hasLocation: false, existing: null })).toBe("ask-note");
    }
  });
  test("adding with a location saves", () => {
    expect(locationSaveRule({ entryType: "attraction", hasLocation: true, existing: null })).toBe("ok");
  });
  test("notes, transport and flights never ask", () => {
    for (const entryType of ["note", "transport", "flight"]) {
      expect(locationSaveRule({ entryType, hasLocation: false, existing: null })).toBe("ok");
    }
  });
  test("editing a legacy entry that never had a location is not blocked", () => {
    expect(locationSaveRule({ entryType: "attraction", hasLocation: false, existing: { hadLocation: false } })).toBe("ok");
  });
  test("an edit that removes the location asks", () => {
    expect(locationSaveRule({ entryType: "food", hasLocation: false, existing: { hadLocation: true } })).toBe("ask-note");
  });
  test("an edit that keeps or changes the location saves", () => {
    expect(locationSaveRule({ entryType: "food", hasLocation: true, existing: { hadLocation: true } })).toBe("ok");
  });
});
