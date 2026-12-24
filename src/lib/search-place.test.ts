// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { recsAroundPlace, searchPlace } from "./search-place";

const item = (o = {}) => ({ id: "e-1", title: "Senso-ji", type: "attraction", subtitle: null, recId: null, ...o });
const rec = (id, name, lat, o = {}) => ({ id, name, type: "food", status: "pending", latitude: lat, longitude: 139.77, google_maps_url: null, ...o });

describe("searchPlace", () => {
  test("own coordinates, then a Maps link, then the linked recommendation", () => {
    expect(searchPlace(item({ latitude: "35.7", longitude: 139.77 }), { latitude: 1, longitude: 1 })).toMatchObject({ lat: 35.7, lng: 139.77 });
    expect(searchPlace(item({ google_maps_url: "https://www.google.com/maps/search/?api=1&query=35.6,139.7" }))).toMatchObject({ lat: 35.6, lng: 139.7 });
    expect(searchPlace(item(), { latitude: 35.5, longitude: 139.5 })).toMatchObject({ lat: 35.5, lng: 139.5 });
  });
  test("no point: not on the map", () => {
    expect(searchPlace(item())).toBeNull();
    expect(searchPlace(item({ latitude: 0, longitude: 0 }))).toBeNull();
  });
});

describe("recsAroundPlace", () => {
  const place = { ...item({ recId: "self" }), lat: 35.7, lng: 139.77, google_maps_url: null };
  test("within the radius, nearest first, without itself or skipped ones", () => {
    const out = recsAroundPlace([rec("far", "Far", 35.8), rec("b", "Bento", 35.708), rec("a", "Atelier", 35.703), rec("self", "Self", 35.7), rec("s", "Skip", 35.701, { status: "skipped" })], place, 1.5);
    expect(out.items.map((i) => i.rec.id)).toEqual(["a", "b"]);
    expect(out.nearest).toBeNull();
  });
  test("none around: the closest one and its distance, never the place itself", () => {
    const out = recsAroundPlace([rec("far", "Far", 35.8), rec("near", "Near", 35.727), rec("self", "Self", 35.7)], place, 1.5);
    expect(out.items).toEqual([]);
    expect([out.nearest.rec.id, out.nearest.label]).toEqual(["near", "3.0 ק״מ"]);
    expect(recsAroundPlace([rec("self", "Self", 35.7)], place, 1.5).nearest).toBeNull();
  });
});
