// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { newVisitExpenseOffer, shouldOfferVisitExpense } from "./visit-expense-offer";

const ctx = { online: true, placeName: "Ichiran" };

describe("shouldOfferVisitExpense", () => {
  test("offers for a fresh online visit with a name", () => {
    expect(shouldOfferVisitExpense(newVisitExpenseOffer(), ctx)).toBe(true);
  });
  test("never offline", () => {
    expect(shouldOfferVisitExpense(newVisitExpenseOffer(), { ...ctx, online: false })).toBe(false);
  });
  test("never after undo", () => {
    expect(shouldOfferVisitExpense({ offered: false, undone: true }, ctx)).toBe(false);
  });
  test("only once per visit", () => {
    expect(shouldOfferVisitExpense({ offered: true, undone: false }, ctx)).toBe(false);
  });
  test("needs a place name", () => {
    expect(shouldOfferVisitExpense(newVisitExpenseOffer(), { ...ctx, placeName: "  " })).toBe(false);
    expect(shouldOfferVisitExpense(newVisitExpenseOffer(), { ...ctx, placeName: null })).toBe(false);
  });
});
