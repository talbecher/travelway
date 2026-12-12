// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { ellipsize, summaryFileName, summaryStats, wrapLines } from "./summary-image";

// One unit per character keeps the expectations readable.
const measure = (s) => s.length;

describe("wrapLines", () => {
  test("fits on one line", () => {
    expect(wrapLines("טוקיו ← קיוטו", 40, measure)).toEqual(["טוקיו ← קיוטו"]);
  });

  test("wraps by words", () => {
    expect(wrapLines("aaa bbb ccc", 7, measure)).toEqual(["aaa bbb", "ccc"]);
  });

  test("cuts after maxLines with an ellipsis", () => {
    const out = wrapLines("aaa bbb ccc ddd eee", 7, measure, 2);
    expect(out.length).toBe(2);
    expect(out[0]).toBe("aaa bbb");
    expect(out[1].endsWith("…")).toBe(true);
    expect(out[1].length).toBeLessThanOrEqual(7);
  });

  test("a single long word is shortened", () => {
    expect(wrapLines("abcdefghij", 5, measure)).toEqual(["abcd…"]);
  });

  test("empty text", () => {
    expect(wrapLines("   ", 10, measure)).toEqual([]);
  });
});

describe("ellipsize", () => {
  test("keeps text that fits", () => expect(ellipsize("abc", 5, measure)).toBe("abc"));
  test("shortens text that does not", () => expect(ellipsize("abcdef", 4, measure)).toBe("abc…"));
});

describe("summaryStats", () => {
  test("four numbers with singular labels", () => {
    const s = { daysCounted: 1, cities: [{}], visited: [{}, {}], km: 1234 };
    expect(summaryStats(s)).toEqual([
      { value: "1", label: "יום" },
      { value: "1", label: "עיר" },
      { value: "2", label: "מקומות שביקרנו" },
      { value: "~1,230", label: "ק״מ בקירוב" },
    ]);
  });
});

describe("summaryFileName", () => {
  test("safe name", () => {
    expect(summaryFileName("יפן: סתיו 2026")).toBe("travelway-summary-יפן-סתיו-2026.png");
    expect(summaryFileName("  ")).toBe("travelway-summary.png");
  });
});

import { gradientStops } from "./summary-image";

describe("gradientStops (destination theme → canvas)", () => {
  test("hex colors in order, alpha kept", () => {
    expect(gradientStops("linear-gradient(135deg, #1a1a2e, #e8614d22)")).toEqual(["#1a1a2e", "#e8614d22"]);
  });
  test("rgba colors", () => {
    expect(gradientStops("linear-gradient(90deg, rgba(0,0,0,0.5), #fff)")).toEqual(["rgba(0,0,0,0.5)", "#fff"]);
  });
  test("missing or one color → fallback", () => {
    expect(gradientStops(null)).toEqual(["#1a1614", "#E8614D22"]);
    expect(gradientStops("#123456")).toEqual(["#1a1614", "#E8614D22"]);
  });
});
