// @ts-ignore -- uses the project's existing bun test runner.
import { describe, expect, it } from "bun:test";
import {
  DEST_PLACE_MAX_ENTRIES,
  DEST_PLACE_STORAGE_KEY,
  PLACE_ID_RE,
  destPlaceKey,
  forgetDestPlace,
  readDestPlace,
  rememberDestPlace,
  type DestPlaceStorage,
} from "./destination-place-cache";

function memory(initial?: string): DestPlaceStorage & { raw: () => string | null } {
  const map = new Map<string, string>();
  if (initial !== undefined) map.set(DEST_PLACE_STORAGE_KEY, initial);
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    raw: () => map.get(DEST_PLACE_STORAGE_KEY) ?? null,
  };
}

const OSAKA = "ChIJ4eIGNFXmAGAR5y9q5G7BW8U";
const KYOTO = "ChIJ8cM8zdaoAWARPR27azYdlsA";

describe("destPlaceKey", () => {
  it("normalizes destination and city, and needs a destination", () => {
    expect(destPlaceKey("  Japan ", " Osaka  City")).toBe("japan|osaka city");
    expect(destPlaceKey("יפן", null)).toBe("יפן|");
    expect(destPlaceKey("", "Osaka")).toBeNull();
    expect(destPlaceKey(null, "Osaka")).toBeNull();
  });
});

describe("remember / read / forget", () => {
  it("keeps one place id per destination and city", () => {
    const s = memory();
    rememberDestPlace(s, "Japan", "Osaka", OSAKA, 1);
    rememberDestPlace(s, "Japan", "Kyoto", KYOTO, 2);
    expect(readDestPlace(s, "japan", "OSAKA")).toBe(OSAKA);
    expect(readDestPlace(s, "Japan", "Kyoto")).toBe(KYOTO);
    expect(readDestPlace(s, "Japan", null)).toBeNull();
    expect(readDestPlace(s, "Italy", "Osaka")).toBeNull();
  });

  it("stores only the place id and a timestamp", () => {
    const s = memory();
    rememberDestPlace(s, "Japan", "Osaka", OSAKA, 5);
    expect(JSON.parse(s.raw()!)).toEqual({ "japan|osaka": { placeId: OSAKA, at: 5 } });
  });

  it("forget removes only that entry (NOT_FOUND → search again)", () => {
    const s = memory();
    rememberDestPlace(s, "Japan", "Osaka", OSAKA, 1);
    rememberDestPlace(s, "Japan", "Kyoto", KYOTO, 2);
    forgetDestPlace(s, "Japan", "Osaka");
    expect(readDestPlace(s, "Japan", "Osaka")).toBeNull();
    expect(readDestPlace(s, "Japan", "Kyoto")).toBe(KYOTO);
  });

  it("ignores invalid place ids", () => {
    const s = memory();
    for (const bad of ["", "short", "has space in it!!", "a/b/c/d/e/f/g", "x".repeat(301), null]) {
      rememberDestPlace(s, "Japan", "Osaka", bad, 1);
    }
    expect(s.raw()).toBeNull();
    expect(PLACE_ID_RE.test(OSAKA)).toBe(true);
  });

  it("drops the oldest entries past the cap", () => {
    const s = memory();
    for (let i = 0; i < DEST_PLACE_MAX_ENTRIES + 3; i++) {
      rememberDestPlace(s, "Japan", `city ${i}`, `${OSAKA}${i}`, i);
    }
    const stored = JSON.parse(s.raw()!);
    expect(Object.keys(stored)).toHaveLength(DEST_PLACE_MAX_ENTRIES);
    expect(readDestPlace(s, "Japan", "city 0")).toBeNull();
    expect(readDestPlace(s, "Japan", `city ${DEST_PLACE_MAX_ENTRIES + 2}`)).toBe(
      `${OSAKA}${DEST_PLACE_MAX_ENTRIES + 2}`,
    );
  });
});

describe("bad storage", () => {
  it("corrupt JSON or wrong shapes read as nothing", () => {
    expect(readDestPlace(memory("{not json"), "Japan", "Osaka")).toBeNull();
    expect(readDestPlace(memory("[]"), "Japan", "Osaka")).toBeNull();
    const mixed = memory(
      JSON.stringify({
        "japan|osaka": { placeId: "bad id!", at: 1 },
        "japan|kyoto": { placeId: KYOTO, at: 2 },
        "japan|nara": { placeId: KYOTO },
      }),
    );
    expect(readDestPlace(mixed, "Japan", "Osaka")).toBeNull();
    expect(readDestPlace(mixed, "Japan", "Nara")).toBeNull();
    expect(readDestPlace(mixed, "Japan", "Kyoto")).toBe(KYOTO);
  });

  it("throwing or missing storage never throws", () => {
    const broken: DestPlaceStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(readDestPlace(broken, "Japan", "Osaka")).toBeNull();
    expect(() => rememberDestPlace(broken, "Japan", "Osaka", OSAKA)).not.toThrow();
    expect(() => forgetDestPlace(broken, "Japan", "Osaka")).not.toThrow();
    expect(readDestPlace(null, "Japan", "Osaka")).toBeNull();
    expect(() => rememberDestPlace(null, "Japan", "Osaka", OSAKA)).not.toThrow();
  });
});
