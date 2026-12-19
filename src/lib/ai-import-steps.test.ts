// @ts-nocheck -- run with `bun test`
import { describe, expect, test } from "bun:test";
import { AI_CHAT_TARGETS, groupEntriesByDay, IMPORT_SHEET_HEADER, IMPORT_STEPS, stopsCountHe } from "./ai-import-steps";

const fmt = (iso) => iso.slice(8, 10) + "." + iso.slice(5, 7);
const DAYS = [
  { day_number: 1, date: "2031-05-01", city_label: "טוקיו" },
  { day_number: 2, date: "2031-05-02", city_label: null },
  { day_number: 3, date: "2031-05-03", city_label: "  " },
];

describe("groupEntriesByDay", () => {
  test("groups in day order, keeps original indexes and the AI order inside a day", () => {
    const entries = [{ day_number: 2, t: "a" }, { day_number: 1, t: "b" }, { day_number: 2, t: "c" }, { day_number: 1, t: "d" }];
    const g = groupEntriesByDay(entries, DAYS, fmt);
    expect(g.map((x) => x.day_number)).toEqual([1, 2]);
    expect(g[0].items.map((x) => [x.index, x.entry.t])).toEqual([[1, "b"], [3, "d"]]);
    expect(g[1].items.map((x) => [x.index, x.entry.t])).toEqual([[0, "a"], [2, "c"]]);
  });
  test("labels show the city and date only when known", () => {
    const g = groupEntriesByDay([{ day_number: 1 }, { day_number: 2 }, { day_number: 3 }, { day_number: 9 }], DAYS, fmt);
    expect(g.map((x) => x.label)).toEqual(["יום 1 · טוקיו · 01.05", "יום 2 · 02.05", "יום 3 · 03.05", "יום 9"]);
  });
  test("no entries, no groups", () => {
    expect(groupEntriesByDay([], DAYS, fmt)).toEqual([]);
  });
});

describe("texts", () => {
  test("three steps, in the planned wording", () => {
    expect(IMPORT_STEPS.copy).toBe("1. העתיקו בקשה");
    expect(IMPORT_STEPS.send).toBe("2. שלחו אותה בצ'אט");
    expect(IMPORT_STEPS.paste).toBe("3. הדביקו כאן את כל התשובה, לא צריך לנקות אותה");
    expect(IMPORT_STEPS.placeholder).toBe("הדביקו את כל התשובה מהצ'אט");
  });
  test("a header for every mode, and the three chats", () => {
    for (const m of ["full", "day", "recs"]) expect(IMPORT_SHEET_HEADER[m].title).toBeTruthy();
    expect(AI_CHAT_TARGETS.map((t) => t.label)).toEqual(["Claude", "ChatGPT", "Gemini"]);
    for (const t of AI_CHAT_TARGETS) expect(t.url.startsWith("https://")).toBe(true);
  });
  test("stop counts", () => {
    expect(stopsCountHe(1)).toBe("תחנה אחת");
    expect(stopsCountHe(4)).toBe("4 תחנות");
  });
});
