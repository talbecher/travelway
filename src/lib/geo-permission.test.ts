// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { geolocationAlreadyGranted } from "./geo-permission";

const geo = { getCurrentPosition() {} };
const nav = (query) => ({ geolocation: geo, permissions: query === undefined ? undefined : { query } });

describe("geolocationAlreadyGranted", () => {
  test("granted → true", async () => {
    expect(await geolocationAlreadyGranted(nav(async () => ({ state: "granted" })))).toBe(true);
  });
  test("prompt / denied → false (never asks)", async () => {
    expect(await geolocationAlreadyGranted(nav(async () => ({ state: "prompt" })))).toBe(false);
    expect(await geolocationAlreadyGranted(nav(async () => ({ state: "denied" })))).toBe(false);
  });
  test("unsupported, partial or throwing API → false", async () => {
    expect(await geolocationAlreadyGranted(undefined)).toBe(false);
    expect(await geolocationAlreadyGranted(nav(undefined))).toBe(false);
    expect(await geolocationAlreadyGranted({ permissions: { query: async () => ({ state: "granted" }) } })).toBe(false);
    expect(await geolocationAlreadyGranted(nav(async () => { throw new TypeError("geolocation not supported"); }))).toBe(false);
    expect(await geolocationAlreadyGranted(nav(() => { throw new Error("sync throw"); }))).toBe(false);
    expect(await geolocationAlreadyGranted(nav(async () => undefined))).toBe(false);
  });
});
