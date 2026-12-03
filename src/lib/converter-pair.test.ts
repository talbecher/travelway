// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { expect, test } from "bun:test";
import { initialConverterPair } from "./converter-pair";

test("opens as trip currency → home currency", () => {
  expect(initialConverterPair("JPY", "ILS")).toEqual({ from: "JPY", to: "ILS" });
  expect(initialConverterPair("thb", "usd")).toEqual({ from: "THB", to: "USD" });
});

test("no trip currency, or the same as home → keep the existing default (null)", () => {
  expect(initialConverterPair(null, "ILS")).toBeNull();
  expect(initialConverterPair(undefined, "ILS")).toBeNull();
  expect(initialConverterPair("  ", "ILS")).toBeNull();
  expect(initialConverterPair("ILS", "ILS")).toBeNull();
});
