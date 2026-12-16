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

import {
  converterCurrencies, converterPillLabel, converterQuickPairs, currencyFractionDigits,
  currencySymbol, fallbackConverterPair,
} from "./converter-pair";

test("fallback pair is home → USD, never home → home (EUR when home is USD)", () => {
  expect(fallbackConverterPair("ILS")).toEqual({ from: "ILS", to: "USD" });
  expect(fallbackConverterPair("usd")).toEqual({ from: "USD", to: "EUR" });
  expect(fallbackConverterPair("")).toEqual({ from: "ILS", to: "USD" });
});

test("Israel trip (trip currency = ILS): no ₪⇄₪ and no duplicate quick pairs", () => {
  const pairs = converterQuickPairs("ILS", "ILS");
  expect(pairs).toEqual([["ILS", "USD"], ["USD", "ILS"], ["ILS", "EUR"], ["EUR", "ILS"]]);
  expect(pairs.every(([f, t]) => f !== t)).toBe(true);
  expect(new Set(pairs.map((p) => p.join(">"))).size).toBe(pairs.length);
  expect(converterPillLabel("ILS", "ILS")).toBe("₪ ⇄ $");
  expect(converterCurrencies("ILS", "ILS")).toEqual(["ILS", "USD", "EUR"]);
});

test("Japan and Italy trips use their own currency, with nothing Japanese for Italy", () => {
  expect(converterPillLabel("ILS", "JPY")).toBe("₪ ⇄ ¥");
  expect(converterPillLabel("ILS", "EUR")).toBe("₪ ⇄ €");
  expect(converterQuickPairs("ILS", "EUR")).toEqual([["ILS", "EUR"], ["EUR", "ILS"], ["USD", "EUR"]]);
  expect(converterQuickPairs("ILS", "JPY")).toEqual([["ILS", "JPY"], ["JPY", "ILS"], ["USD", "JPY"], ["EUR", "JPY"]]);
  expect(converterCurrencies("ILS", "EUR")).not.toContain("JPY");
  expect(converterCurrencies("ILS", "JPY", "THB")).toEqual(["ILS", "JPY", "USD", "EUR", "THB"]);
});

test("no trip currency → home against USD", () => {
  expect(converterPillLabel("ILS", "")).toBe("₪ ⇄ $");
  expect(converterQuickPairs("ILS", "")[0]).toEqual(["ILS", "USD"]);
});

test("symbols and fraction digits come from the currency, not from JPY", () => {
  expect(currencySymbol("jpy")).toBe("¥");
  expect(currencySymbol("XXXX9")).toBe("XXXX9");
  expect(currencyFractionDigits("JPY")).toBe(0);
  expect(currencyFractionDigits("ILS")).toBe(2);
  expect(currencyFractionDigits("not-a-code")).toBe(2);
});
