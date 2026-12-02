// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { cityFromLabel, newRecFromStop, stopVisitEligible, stopVisitPlan, visitMatchRec } from "./stop-visit";
import { stopSavedRecLocation } from "./day-location";

const rec = (id: string, name: string, status = "wishlist", lat = 35.0149, lng = 135.7944) => ({
  id, name, city: "Kyoto", status, latitude: lat, longitude: lng, google_maps_url: null,
});
const stop = (over: Record<string, unknown> = {}) => ({
  entry_type: "attraction",
  title: "Eikandō",
  location_name: "Eikando, Kyoto",
  latitude: null,
  longitude: null,
  google_maps_url: null,
  photo_url: null,
  linked_recommendation_id: null,
  linked_hotel_id: null,
  ...over,
});
const ctx = (over: Record<string, unknown> = {}) => ({ linkedRec: null, recs: [], recsLoaded: true, city: "קיוטו", ...over });

describe("stopVisitEligible", () => {
  test("attraction, food and shopping only", () => {
    for (const t of ["attraction", "food", "shopping"]) expect(stopVisitEligible(t)).toBe(true);
    for (const t of ["transport", "flight", "hotel_checkin", "note", "", null]) expect(stopVisitEligible(t)).toBe(false);
  });
});

describe("stopVisitPlan", () => {
  test("ineligible types never get a plan", () => {
    expect(stopVisitPlan(stop({ entry_type: "transport" }), ctx()).kind).toBe("none");
    expect(stopVisitPlan(stop({ entry_type: "note" }), ctx()).kind).toBe("none");
  });

  test("linked → linked rec, with its visited state", () => {
    const r = rec("r1", "Eikandō");
    const p = stopVisitPlan(stop({ linked_recommendation_id: "r1" }), ctx({ linkedRec: r }));
    expect(p).toEqual({ kind: "linked", rec: r, visited: false });
    const v = rec("r1", "Eikandō", "visited");
    expect(stopVisitPlan(stop({ linked_recommendation_id: "r1" }), ctx({ linkedRec: v })).visited).toBe(true);
  });

  test("linked but the row is not loaded yet → none (never creates)", () => {
    expect(stopVisitPlan(stop({ linked_recommendation_id: "r1" }), ctx()).kind).toBe("none");
    expect(stopVisitPlan(stop({ linked_recommendation_id: "r1" }), ctx({ linkedRec: rec("other", "x") })).kind).toBe("none");
  });

  test("unlinked with a single saved match → matched", () => {
    const r = rec("eik", "Eikando");
    const p = stopVisitPlan(stop(), ctx({ recs: [r, rec("x", "Kinkakuji", "wishlist", 35.03, 135.72)] }));
    expect(p.kind).toBe("matched");
    expect(p.rec.id).toBe("eik");
    expect(p.visited).toBe(false);
    expect(stopVisitPlan(stop(), ctx({ recs: [rec("eik", "Eikando", "visited")] })).visited).toBe(true);
  });

  test("saved list still loading → none, so nothing is created", () => {
    expect(stopVisitPlan(stop(), ctx({ recsLoaded: false })).kind).toBe("none");
  });

  test("no link and no match → create from the stop", () => {
    const p = stopVisitPlan(stop({ title: "Ramen Ichiran", entry_type: "food", location_name: "Ichiran Shibuya, Tokyo" }), ctx({ recs: [rec("eik", "Eikando")] }));
    expect(p.kind).toBe("create");
    expect(p.draft.name).toBe("Ramen Ichiran");
    expect(p.draft.type).toBe("food");
  });

  test("nothing to name it → none", () => {
    expect(stopVisitPlan(stop({ title: " ", location_name: null }), ctx()).kind).toBe("none");
  });
});

describe("newRecFromStop", () => {
  test("copies the stop's own fields and the day's city", () => {
    expect(
      newRecFromStop(
        stop({ title: " Fushimi Inari ", location_name: "Fushimi Inari Taisha, Kyoto", latitude: "34.9671", longitude: 135.7727, google_maps_url: "https://maps.google.com/?q=x", photo_url: "p.jpg" }),
        " קיוטו ",
      ),
    ).toEqual({
      name: "Fushimi Inari",
      type: "attraction",
      address: "Fushimi Inari Taisha, Kyoto",
      city: "קיוטו",
      latitude: 34.9671,
      longitude: 135.7727,
      google_maps_url: "https://maps.google.com/?q=x",
      photo_url: "p.jpg",
    });
  });

  test("title missing → place name before the comma; no point, no city", () => {
    const d = newRecFromStop(stop({ title: "", location_name: "Nishiki Market, Kyoto", entry_type: "shopping" }), null);
    expect(d.name).toBe("Nishiki Market");
    expect(d.type).toBe("attraction");
    expect(d.latitude).toBeNull();
    expect(d.longitude).toBeNull();
    expect(d.city).toBeNull();
  });

  test("never borrows a linked/matched location — own point only", () => {
    const d = newRecFromStop(stop({ linked_location: { latitude: 1, longitude: 2 } }));
    expect(d.latitude).toBeNull();
  });
});

describe("visitMatchRec (stop with its own point)", () => {
  // Eikandō, Kyoto ≈ 35.0149, 135.7944. 0.00045° lat ≈ 50 m; 0.018° lat ≈ 2 km.
  const zen = (id: string, lat: number, lng = 135.7944, status = "wishlist") => rec(id, "Eikando Zenrin-ji", status, lat, lng);
  const located = stop({ title: "Eikandō Zenrin-ji — שלכת", location_name: "Eikando Zenrin-ji, Kyoto", latitude: 35.0149, longitude: 135.7944 });

  test("same name 50 m away → matched (map source still ignores it)", () => {
    const r = zen("z", 35.0149 + 0.00045);
    expect(visitMatchRec(located, [r])?.id).toBe("z");
    const p = stopVisitPlan(located, ctx({ recs: [r] }));
    expect(p.kind).toBe("matched");
    expect(p.rec.id).toBe("z");
    // stopSavedRecLocation itself is unchanged: a located stop never borrows.
    expect(stopSavedRecLocation(located, [r])).toBeNull();
  });

  test("same name 2 km away → no match, create", () => {
    const r = zen("far", 35.0149 + 0.018);
    expect(visitMatchRec(located, [r])).toBeNull();
    expect(stopVisitPlan(located, ctx({ recs: [r] })).kind).toBe("create");
  });

  test("two matches within 300 m → no match, create", () => {
    const recs = [zen("a", 35.0149 + 0.00045), zen("b", 35.0149 - 0.0009)];
    expect(visitMatchRec(located, recs)).toBeNull();
    expect(stopVisitPlan(located, ctx({ recs })).kind).toBe("create");
  });

  test("near but a different name → no match", () => {
    expect(visitMatchRec(located, [rec("k", "Nanzen-ji", "wishlist", 35.0151, 135.7944)])).toBeNull();
  });

  test("a far same-name rec does not block a single near match", () => {
    const recs = [zen("near", 35.0149 + 0.00045), zen("far", 35.0149 + 0.018)];
    expect(visitMatchRec(located, recs)?.id).toBe("near");
  });

  test("stop without a point → exactly stopSavedRecLocation, as before", () => {
    const s = stop({ title: "Eikandō", location_name: "Eikando, Kyoto" });
    const recs = [rec("eik", "Eikando"), rec("x", "Kinkakuji", "wishlist", 35.03, 135.72)];
    expect(visitMatchRec(s, recs)).toBe(stopSavedRecLocation(s, recs));
    expect(visitMatchRec(s, recs)?.id).toBe("eik");
    // A same-name rec far away still matches by name only (unchanged #36/#37 rule).
    expect(visitMatchRec(s, [rec("eik", "Eikando", "wishlist", 35.2, 135.9)])?.id).toBe("eik");
  });
});

describe("cityFromLabel", () => {
  test("first part of a day's city label", () => {
    expect(cityFromLabel("טוקיו · שינג׳וקו")).toBe("טוקיו");
    expect(cityFromLabel("Kyoto, Japan")).toBe("Kyoto");
    expect(cityFromLabel("Osaka / Nara")).toBe("Osaka");
    expect(cityFromLabel("קיוטו - ארשיאמה")).toBe("קיוטו");
    expect(cityFromLabel("X")).toBe("");
    expect(cityFromLabel(null)).toBe("");
  });
});
