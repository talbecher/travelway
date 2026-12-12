// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { exclusionsOf, parseSummaryLocal, tripLocal, withExcluded, withHero } from "./summary-local";

describe("summary local choices", () => {
  test("bad JSON / shapes are ignored", () => {
    expect(parseSummaryLocal(null)).toEqual({});
    expect(parseSummaryLocal("{")).toEqual({});
    expect(parseSummaryLocal("[1]")).toEqual({});
    expect(parseSummaryLocal('{"t":{"heroRecId":5,"stops":["a",1,"a"],"expenses":"x"}}')).toEqual({ t: { heroRecId: null, stops: ["a"], expenses: [] } });
  });

  test("hero choice per trip, only the id", () => {
    let all = withHero({}, "t1", "rec-1");
    all = withHero(all, "t2", "rec-2");
    expect(tripLocal(all, "t1").heroRecId).toBe("rec-1");
    expect(tripLocal(all, "t2").heroRecId).toBe("rec-2");
    expect(tripLocal(all, "t3")).toEqual({ heroRecId: null, stops: [], expenses: [] });
    expect(JSON.stringify(all)).not.toContain("http");
  });

  test("exclusions add / remove without duplicates", () => {
    let all = withExcluded({}, "t", "stops", "s1", true);
    all = withExcluded(all, "t", "stops", "s1", true);
    all = withExcluded(all, "t", "expenses", "e1", true);
    expect(tripLocal(all, "t")).toEqual({ heroRecId: null, stops: ["s1"], expenses: ["e1"] });
    all = withExcluded(all, "t", "stops", "s1", false);
    const ex = exclusionsOf(tripLocal(all, "t"));
    expect([...ex.stops]).toEqual([]);
    expect([...ex.expenses]).toEqual(["e1"]);
  });

  test("round trip through JSON", () => {
    const all = withExcluded(withHero({}, "t", "r"), "t", "stops", "s", true);
    expect(parseSummaryLocal(JSON.stringify(all))).toEqual(all);
  });
});
