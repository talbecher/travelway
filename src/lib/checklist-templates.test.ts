// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { templateItemsFor } from "./checklist-templates";

const titles = (dest) => templateItemsFor("bookings", dest).map((t) => t.title);

describe("templateItemsFor: JR Pass only on Japan trips", () => {
  test("Japan in every stored spelling", () => {
    for (const d of ["יפן", "japan", "Japan", " יפן ", "JP"]) {
      expect(titles(d)).toContain("JR Pass (אם רלוונטי)");
    }
  });
  test("Italy, Israel, Thailand, unknown, empty: no JR Pass, everything else stays", () => {
    const all = titles("יפן").filter((t) => !t.startsWith("JR Pass"));
    for (const d of ["איטליה", "ישראל", "תאילנד", "ארץ לא ידועה", "", null, undefined]) {
      expect(titles(d)).not.toContain("JR Pass (אם רלוונטי)");
      expect(titles(d)).toEqual(all);
    }
  });
  test("categories without country-specific items are identical for every trip", () => {
    expect(templateItemsFor("health", "יפן")).toEqual(templateItemsFor("health", "איטליה"));
  });
});
