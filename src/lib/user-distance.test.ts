// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { distanceFromUser } from "./user-distance";

const at = (accuracy: number | null) => ({ lat: 35.7, lng: 139.77, accuracy });

describe("distanceFromUser", () => {
  test("meters and kilometers", () => {
    expect(distanceFromUser(at(10), { lat: 35.70315, lng: 139.77 })).toBe("350 מ׳ ממך");
    expect(distanceFromUser(at(10), { lat: 35.718, lng: 139.77 })).toBe("2.0 ק״מ ממך");
    expect(distanceFromUser(at(null), { lat: 35.7, lng: 139.77 })).toBe("0 מ׳ ממך");
  });

  test("a rough position says nothing about a closer stop, but still about a far one", () => {
    expect(distanceFromUser(at(800), { lat: 35.70315, lng: 139.77 })).toBeNull();
    expect(distanceFromUser(at(800), { lat: 35.718, lng: 139.77 })).toBe("2.0 ק״מ ממך");
    expect(distanceFromUser(at(90), { lat: 35.7001, lng: 139.77 })).toBe("11 מ׳ ממך");
  });

  test("an invalid point gives nothing", () => {
    expect(distanceFromUser(at(10), { lat: NaN, lng: 139 })).toBeNull();
  });
});
