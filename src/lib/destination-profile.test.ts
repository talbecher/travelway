// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { COUNTRIES } from "./countries";
import { DESTINATION_PROFILES, WORLD_VIEW, deviceTimeZone, tripMapView, tripTimeZone } from "./destination-profile";
import { dateKeyInTimeZone } from "./documents-by-date";

describe("destination profiles", () => {
  test("every code is a real country, every zone is a valid IANA zone, every view is sane", () => {
    const codes = new Set(COUNTRIES.map((c) => c.code));
    for (const [code, p] of Object.entries(DESTINATION_PROFILES)) {
      expect(codes.has(code)).toBe(true);
      if (p.timeZone) expect(() => new Intl.DateTimeFormat("en", { timeZone: p.timeZone })).not.toThrow();
      expect(Math.abs(p.center.lat)).toBeLessThanOrEqual(90);
      expect(Math.abs(p.center.lng)).toBeLessThanOrEqual(180);
      expect(Number.isInteger(p.zoom) && p.zoom >= 3 && p.zoom <= 12).toBe(true);
    }
  });
  test("Japan, Israel and Italy zones", () => {
    expect(tripTimeZone("יפן")).toBe("Asia/Tokyo");
    expect(tripTimeZone("japan")).toBe("Asia/Tokyo");
    expect(tripTimeZone(" יפן ")).toBe("Asia/Tokyo");
    expect(tripTimeZone("ישראל")).toBe("Asia/Jerusalem");
    expect(tripTimeZone("איטליה")).toBe("Europe/Rome");
    expect(tripTimeZone("תאילנד")).toBe("Asia/Bangkok");
  });
  test("several zones or unknown or missing: no trip zone (device clock)", () => {
    for (const v of ['ארה"ב', "Australia", "ברזיל", "ארץ לא ידועה", "", null, undefined]) {
      expect(tripTimeZone(v)).toBeNull();
    }
    expect(deviceTimeZone().length).toBeGreaterThan(0);
  });
  test("midnight rollover is per trip zone, not Tokyo", () => {
    const t = new Date("2026-11-28T20:30:00Z");
    expect(dateKeyInTimeZone(t, tripTimeZone("יפן"))).toBe("2026-11-29");
    expect(dateKeyInTimeZone(t, tripTimeZone("איטליה"))).toBe("2026-11-28");
    expect(dateKeyInTimeZone(t, tripTimeZone("ישראל"))).toBe("2026-11-28");
    expect(dateKeyInTimeZone(new Date("2026-11-28T22:30:00Z"), tripTimeZone("ישראל"))).toBe("2026-11-29");
  });
  test("map view: the country, else the world; never Tokyo for another country", () => {
    expect(tripMapView("יפן").center.lng).toBeGreaterThan(130);
    expect(tripMapView("איטליה").center.lng).toBeLessThan(20);
    expect(tripMapView("ארה\"ב").center.lat).toBeCloseTo(39.8);
    expect(tripMapView(null)).toEqual(WORLD_VIEW);
    expect(tripMapView("ארץ לא ידועה")).toEqual(WORLD_VIEW);
  });
});
