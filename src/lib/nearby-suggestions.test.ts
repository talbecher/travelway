// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { herePlace, nearbySuggestions, suggestionPlace } from "./nearby-suggestions";

const user = { lat: 35.7, lng: 139.77 };
const rec = (id, lat, o = {}) => ({ id, name: `Rec ${id}`, type: "food", latitude: lat, longitude: 139.77, google_maps_url: null, city: "Tokyo", ...o });
const g = (id, lat, o = {}) => ({ id, name: `G ${id}`, latitude: lat, longitude: 139.77, primaryType: "cafe", googleMapsUri: "https://maps.google.com/?cid=1", shortAddress: "Ueno", ...o });

describe("nearbySuggestions", () => {
  test("up to four saved within 1 km first, then Google, nearest first", () => {
    const recs = [rec("5", 35.7085), rec("1", 35.701), rec("2", 35.702), rec("3", 35.703), rec("4", 35.704), rec("far", 35.72)];
    const out = nearbySuggestions(user, recs, [g("b", 35.702), g("a", 35.7005)]);
    expect(out.map((c) => c.key)).toEqual(["rec:1", "rec:2", "rec:3", "rec:4", "g:a", "g:b"]);
  });
  test("without Google results only saved places are returned", () => {
    expect(nearbySuggestions(user, [rec("1", 35.701)], []).map((c) => c.kind)).toEqual(["saved"]);
  });
});

describe("suggestionPlace", () => {
  test("a saved place keeps its recommendation link and details", () => {
    const recs = [rec("1", 35.701, { address: "1-1 Ueno", provider: "google", provider_place_id: "pid", photo_url: "p.jpg" })];
    const [chip] = nearbySuggestions(user, recs, []);
    expect(suggestionPlace(chip, recs, [])).toMatchObject({ name: "Rec 1", address: "1-1 Ueno", latitude: 35.701, recId: "1", placeId: "pid", primaryType: "restaurant", photo_url: "p.jpg" });
  });
  test("a Google place has its id and type, and no recommendation", () => {
    const google = [g("a", 35.7005)];
    const [chip] = nearbySuggestions(user, [], google);
    const place = suggestionPlace(chip, [], google);
    expect(place).toMatchObject({ name: "G a", address: "Ueno", placeId: "a", primaryType: "cafe", photo_url: null });
    expect(place.recId).toBeUndefined();
  });
  test("the current position is only a point with a coordinates link", () => {
    expect(herePlace(user)).toMatchObject({ latitude: 35.7, longitude: 139.77, google_maps_url: "https://www.google.com/maps/search/?api=1&query=35.7,139.77" });
  });
});
