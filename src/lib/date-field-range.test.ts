// @ts-nocheck -- bun:test types are not installed; follows existing tests.
import { describe, expect, test } from "bun:test";
import { dateFieldRange } from "./date-field-range";

const today = new Date(2026, 11, 14);

describe("trip date selection", () => {
  test("new trips can start and end after December 2026", () => {
    const range = dateFieldRange(today);
    expect(new Date(2027, 0, 1) > range.startMonth).toBe(true);
    expect(new Date(2027, 11, 31) < range.endMonth).toBe(true);
    expect(new Date(2030, 11, 31) < range.endMonth).toBe(true);
  });

  test("editing an old trip can extend its end into 2027", () => {
    const range = dateFieldRange(today, new Date(2026, 11, 26), new Date(2026, 10, 19));
    expect(range.startMonth).toEqual(new Date(2026, 10, 19));
    expect(new Date(2027, 0, 5) < range.endMonth).toBe(true);
  });

  test("explicit minimum and maximum remain authoritative", () => {
    const min = new Date(2027, 0, 3);
    const max = new Date(2027, 0, 20);
    expect(dateFieldRange(today, undefined, min, max)).toEqual({ startMonth: min, endMonth: max });
  });

  test("saved dates outside the default window remain reachable", () => {
    const selected = new Date(2150, 0, 1);
    const range = dateFieldRange(today, selected);
    expect(selected < range.endMonth).toBe(true);
  });
});