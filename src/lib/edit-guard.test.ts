// @ts-nocheck -- run with `bun test`; bun:test types are not installed for tsc
import { describe, expect, test } from "bun:test";
import { diffPatch, emptiedFields, emptiedQuestion, isDirty, restorableRow, sameValue } from "./edit-guard";
import { flightNumberFromTitle, keepUnlessChanged, notesWithExtra, parseDescFields } from "./entry-desc";

describe("diffPatch", () => {
  test("keeps only changed keys, with their stored values for undo", () => {
    const before = { title: "A", description: "long text", time_of_day: "10:00", latitude: "35.1", longitude: 139 };
    const d = diffPatch(before, { title: "A", description: "short", time_of_day: "10:00", latitude: 35.1, longitude: 139 });
    expect(d.patch).toEqual({ description: "short" });
    expect(d.prev).toEqual({ description: "long text" });
    expect(d.keys).toEqual(["description"]);
  });
  test("a key missing before is restored as null", () => {
    const d = diffPatch({}, { notes: "x" });
    expect(d.prev).toEqual({ notes: null });
  });
  test("undefined patch values are not written", () => {
    expect(diffPatch({ rating: 3 }, { rating: undefined, review: "x" }).keys).toEqual(["review"]);
  });
  test("numbers compare by value", () => {
    expect(sameValue("latitude", "35.10", 35.1)).toBe(true);
    expect(sameValue("title", "1", 1)).toBe(false);
  });
});

describe("emptiedFields", () => {
  test("text emptied, time removed and location removed", () => {
    const before = { title: "x", description: "keep me", time_of_day: "09:00", latitude: 1, longitude: 2, notes: null };
    const patch = { description: "  ", time_of_day: null, latitude: null, longitude: null, notes: "" };
    expect(emptiedFields(before, patch)).toEqual(["description", "time_of_day", "location"]);
  });
  test("untouched or already-empty fields never count", () => {
    expect(emptiedFields({ description: "a", notes: "" }, { notes: null, title: "t" })).toEqual([]);
  });
  test("moving a point is not removing it", () => {
    expect(emptiedFields({ latitude: 1, longitude: 2 }, { latitude: 3, longitude: 4 })).toEqual([]);
  });
  test("the question names the fields", () => {
    expect(emptiedQuestion(["description"])).toBe("מחקת את התיאור. לשמור בכל זאת?");
    expect(emptiedQuestion(["description", "time_of_day"])).toBe("מחקת את התיאור ואת השעה. לשמור בכל זאת?");
    expect(emptiedQuestion(["location"])).toBe("מחקת את המיקום. לשמור בכל זאת?");
  });
});

describe("isDirty", () => {
  test("null vs empty string is not a change", () => {
    expect(isDirty({ notes: null, title: "a" }, { notes: "", title: "a" })).toBe(false);
  });
  test("a typed character is a change", () => {
    expect(isDirty({ notes: "a" }, { notes: "ab" })).toBe(true);
  });
});

describe("restorableRow", () => {
  test("drops generated columns, keeps id and links", () => {
    const row = { id: "r1", name: "Ichiran", name_norm: "ichiran", trip_id: "t", linked: null };
    expect(restorableRow("recommendations", row)).toEqual({ id: "r1", name: "Ichiran", trip_id: "t", linked: null });
    expect(restorableRow("day_entries", { id: "e", title: "x" })).toEqual({ id: "e", title: "x" });
  });
});

describe("parseDescFields (the edit-form wipe bug)", () => {
  const KEYS = ["סוג", "מוצא", "יעד", "משך", "הערות"];
  test("free text (AI import) is kept as extra, not dropped", () => {
    const p = parseDescFields("רכבת מהירה לקיוטו, לקנות JR Pass\nרציף 14", KEYS);
    expect(p.fields["מוצא"]).toBe("");
    expect(notesWithExtra(p)).toBe("רכבת מהירה לקיוטו, לקנות JR Pass\nרציף 14");
  });
  test("multi-line notes keep every line", () => {
    const p = parseDescFields("סוג: ראמן\nהערות: שורה 1\nשורה 2", ["סוג", "הערות"]);
    expect(p.fields["סוג"]).toBe("ראמן");
    expect(p.fields["הערות"]).toBe("שורה 1\nשורה 2");
  });
  test("structured description round-trips", () => {
    const p = parseDescFields("סוג: רכבת\nמוצא: טוקיו\nיעד: קיוטו\nמשך: 2.5 שעות", KEYS);
    expect(p.fields).toEqual({ "סוג": "רכבת", "מוצא": "טוקיו", "יעד": "קיוטו", "משך": "2.5 שעות", "הערות": "" });
    expect(p.extra).toBe("");
  });
  test("an unchanged form keeps the stored text exactly", () => {
    expect(keepUnlessChanged("סוג: רכבת", "סוג: רכבת", "free text")).toBe("free text");
    expect(keepUnlessChanged("סוג: רכבת", "סוג: מטרו", "free text")).toBe("סוג: מטרו");
  });
  test("flight number from title", () => {
    expect(flightNumberFromTitle("LY 083 TLV→NRT", "TLV", "NRT")).toBe("LY 083");
    expect(flightNumberFromTitle("טיסה לטוקיו", "", "")).toBe("טיסה לטוקיו");
  });
});
