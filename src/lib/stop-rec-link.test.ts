// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { linkedRecNameConflict, stopNamesLinkedRec } from "./stop-rec-link";

const menya = { name: "Men-ya Inoichi Hanare", city: "Kyoto" };
const katsukura = {
  title: "אפשרות ערב 1 — Katsukura Shijo Higashinotoin (טונקאטסו)",
  location_name: "Katsukura Shijo Higashinotoin",
};

describe("stop vs linked recommendation name", () => {
  test("Katsukura stop linked to Men-ya Inoichi Hanare: conflict, no match", () => {
    expect(linkedRecNameConflict(katsukura, menya)).toBe(true);
    expect(stopNamesLinkedRec(katsukura, menya)).toBe(false);
  });

  test("Eikando ↔ Eikandō Temple: match, no conflict (macron, generic word)", () => {
    const stop = { title: "Eikando", location_name: null };
    const rec = { name: "Eikandō Temple", city: "Kyoto" };
    expect(stopNamesLinkedRec(stop, rec)).toBe(true);
    expect(linkedRecNameConflict(stop, rec)).toBe(false);
  });

  test("the original ramen stop still matches its own recommendation", () => {
    const stop = { title: "Men-ya Inoichi Hanare (ראמן)", location_name: "Men-ya Inoichi Hanare, Kyoto" };
    expect(stopNamesLinkedRec(stop, menya)).toBe(true);
    expect(linkedRecNameConflict(stop, menya)).toBe(false);
  });

  test("a Hebrew-decorated title with the place in location_name matches", () => {
    const stop = { title: "ארוחת ערב", location_name: "Eikandō (Zenrin-ji), Kyoto" };
    const rec = { name: "Eikandō (Zenrin-ji)", city: "Kyoto" };
    expect(stopNamesLinkedRec(stop, rec)).toBe(true);
    expect(linkedRecNameConflict(stop, rec)).toBe(false);
  });

  test("partial overlap: no conflict, but not a strict match either", () => {
    const stop = { title: "Nishiki Market lunch", location_name: null };
    const rec = { name: "Nishiki Tenmangu Shrine", city: "Kyoto" };
    expect(linkedRecNameConflict(stop, rec)).toBe(false);
    expect(stopNamesLinkedRec(stop, rec)).toBe(false);
  });

  test("city words alone never count as overlap", () => {
    const stop = { title: "Kyoto Katsukura", location_name: null };
    const rec = { name: "Kyoto Ramen Koji Inoichi", city: "Kyoto" };
    expect(linkedRecNameConflict(stop, rec)).toBe(true);
  });

  test("no signature on either side: never a conflict (no warning on doubt)", () => {
    expect(linkedRecNameConflict({ title: "Ramen", location_name: null }, menya)).toBe(false);
    expect(linkedRecNameConflict(katsukura, { name: "Ramen Shop", city: null })).toBe(false);
    expect(linkedRecNameConflict({ title: "", location_name: "" }, menya)).toBe(false);
    expect(stopNamesLinkedRec({ title: "", location_name: "" }, menya)).toBe(false);
  });
});
