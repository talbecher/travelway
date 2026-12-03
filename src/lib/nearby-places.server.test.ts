// @ts-nocheck -- run with `bun test`
import { describe, expect, test } from "bun:test";
import {
  fetchNearbyPlaces,
  parseNearbyInput,
  NEARBY_FIELD_MASK,
  NEARBY_SEARCH_URL,
} from "./nearby-places.server";

const mockFetch = (respond) => {
  const f = async (url, init) => {
    f.calls.push({ url, init });
    return respond(url, init);
  };
  f.calls = [];
  return f;
};

const API = {
  places: [
    {
      id: "A",
      displayName: { text: "Ichiran" },
      location: { latitude: 35.1, longitude: 135.1 },
      primaryType: "ramen_restaurant",
      googleMapsUri: "https://maps.google.com/?cid=1",
      shortFormattedAddress: "Shibuya 1",
    },
    { id: "B", displayName: { text: "" }, location: { latitude: 1, longitude: 1 } },
    { id: "C", displayName: { text: "No location" } },
  ],
};

describe("fetchNearbyPlaces", () => {
  test("one POST to Nearby Search with 300 m, 10 results, DISTANCE and the minimal field mask", async () => {
    const f = mockFetch(() => new Response(JSON.stringify(API), { status: 200 }));
    const r = await fetchNearbyPlaces("KEY", { lat: 35, lng: 135 }, f);
    expect(f.calls.length).toBe(1);
    const { url, init } = f.calls[0];
    expect(url).toBe(NEARBY_SEARCH_URL);
    expect(init.method).toBe("POST");
    expect(init.headers["X-Goog-Api-Key"]).toBe("KEY");
    expect(init.headers["X-Goog-FieldMask"]).toBe(NEARBY_FIELD_MASK);
    expect(NEARBY_FIELD_MASK.split(",").sort()).toEqual(
      ["places.displayName", "places.googleMapsUri", "places.id", "places.location", "places.primaryType", "places.shortFormattedAddress"],
    );
    expect(JSON.parse(init.body)).toEqual({
      locationRestriction: { circle: { center: { latitude: 35, longitude: 135 }, radius: 300 } },
      maxResultCount: 10,
      rankPreference: "DISTANCE",
      languageCode: "he",
    });
    expect(r).toEqual({
      places: [
        {
          id: "A",
          name: "Ichiran",
          latitude: 35.1,
          longitude: 135.1,
          primaryType: "ramen_restaurant",
          googleMapsUri: "https://maps.google.com/?cid=1",
          shortAddress: "Shibuya 1",
        },
      ],
    });
  });

  test("no key → no request", async () => {
    const f = mockFetch(() => new Response("{}"));
    expect(await fetchNearbyPlaces(undefined, { lat: 1, lng: 1 }, f)).toEqual({ places: [], error: "missing_api_key" });
    expect(f.calls.length).toBe(0);
  });

  test("HTTP error and network error → empty list with an error code", async () => {
    const bad = mockFetch(() => new Response("quota", { status: 429 }));
    expect(await fetchNearbyPlaces("K", { lat: 1, lng: 1 }, bad)).toEqual({ places: [], error: "upstream_error" });
    const down = mockFetch(() => { throw new TypeError("offline"); });
    expect(await fetchNearbyPlaces("K", { lat: 1, lng: 1 }, down)).toEqual({ places: [], error: "network_error" });
  });
});

describe("parseNearbyInput", () => {
  test("accepts valid numbers, rejects strings and out-of-range", () => {
    expect(parseNearbyInput({ lat: 35.5, lng: -120 })).toEqual({ lat: 35.5, lng: -120 });
    expect(() => parseNearbyInput({ lat: "35", lng: 1 })).toThrow();
    expect(() => parseNearbyInput({ lat: 91, lng: 1 })).toThrow();
    expect(() => parseNearbyInput({ lat: 1, lng: NaN })).toThrow();
    expect(() => parseNearbyInput(null)).toThrow();
  });
});
