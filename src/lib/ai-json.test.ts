// @ts-nocheck -- run with `bun test`
import { describe, expect, test } from "bun:test";
import { cleanAIText, JSON_ERROR_HE, looseDate, looseDayNumber, looseTime, pickJson, repairJson, skippedNoteHe } from "./ai-json";
import { defaultIcon, extractJsonBlock, normalizeImportRoot, parseAIResponse } from "./ai-import";
import { parseChecklistImport } from "./checklist-import";

const F = "```";
const DAYS = [1, 2, 3];
const BY_DATE = { "2031-05-01": 1, "2031-05-02": 2, "2031-05-03": 3 };
const paste = (text, days = DAYS) => parseAIResponse(text, days, { dayByDate: BY_DATE, loose: true });
const day = (n, entries) => ({ day_number: n, entries });
const good = { version: 1, itinerary: [day(1, [{ title: "מקדש", entry_type: "attraction", time_of_day: "09:00" }])] };

describe("repairJson", () => {
  test("trailing commas before } and ]", () => {
    expect(JSON.parse(repairJson('{"a":[1,2,],"b":{"c":1,},}'))).toEqual({ a: [1, 2], b: { c: 1 } });
  });
  test("// and /* */ comments outside strings; URLs inside strings kept", () => {
    const s = '{\n  // the plan\n  "url": "https://x.com/a//b", /* note */ "n": 1 // end\n}';
    expect(JSON.parse(repairJson(s))).toEqual({ url: "https://x.com/a//b", n: 1 });
  });
  test("comment between a trailing comma and the closer", () => {
    expect(JSON.parse(repairJson('{"a":1, // last\n}'))).toEqual({ a: 1 });
  });
  test("smart double quotes as delimiters", () => {
    expect(JSON.parse(repairJson("{\u201Ctitle\u201D: \u201Cשוק\u201D, \u201Cn\u201D: 2}"))).toEqual({ title: "שוק", n: 2 });
    expect(JSON.parse(repairJson("{\u201Dtitle\u201D: \u201Dx\u201D}"))).toEqual({ title: "x" });
  });
  test("smart quotes and commas inside ASCII strings are never touched", () => {
    const s = '{"t": "\u201Cציטוט\u201D, עם פסיק,]", "u": 1}';
    expect(JSON.parse(repairJson(s))).toEqual({ t: "\u201Cציטוט\u201D, עם פסיק,]", u: 1 });
  });
  test("escaped quotes inside strings", () => {
    expect(JSON.parse(repairJson('{"t": "a \\"b\\", c",}'))).toEqual({ t: 'a "b", c' });
  });
});

describe("cleanAIText", () => {
  test("removes bidi marks and BOM, turns NBSP into spaces", () => {
    expect(cleanAIText("\uFEFF\u200F{\u00A0\"a\":\u202F1\u200E}\u2069")).toBe('{ "a": 1}');
  });
});

describe("pickJson", () => {
  const any = () => true;
  test("text around a ```json fence", () => {
    const r = pickJson(`הנה המסלול שלכם:\n${F}json\n{"a":1}\n${F}\nבהצלחה!`, any);
    expect(r).toEqual({ ok: true, value: { a: 1 } });
  });
  test("plain ``` and ~~~ fences", () => {
    expect(pickJson(`${F}\n{"a":2}\n${F}`, any)).toEqual({ ok: true, value: { a: 2 } });
    expect(pickJson("~~~json\n{\"a\":3}\n~~~", any)).toEqual({ ok: true, value: { a: 3 } });
  });
  test("no fence, prose with stray brackets before and after", () => {
    const r = pickJson('ראו הערה [1] ו-{כאן}. {"a":4} וגם [2].', (v) => v && v.a === 4);
    expect(r).toEqual({ ok: true, value: { a: 4 } });
  });
  test("a stray opening brace in prose does not hide the JSON", () => {
    expect(pickJson('שימו לב { זה חשוב\n{"a":5}', (v) => v.a === 5)).toEqual({ ok: true, value: { a: 5 } });
  });
  test("two blocks: the last valid one wins", () => {
    const t = `${F}json\n{"v":1}\n${F}\nתיקון:\n${F}json\n{"v":2}\n${F}`;
    expect(pickJson(t, any)).toEqual({ ok: true, value: { v: 2 } });
  });
  test("two blocks, the last one broken: the earlier valid one is used", () => {
    const t = `${F}json\n{"v":1}\n${F}\n${F}json\n{"v": oops}\n${F}`;
    expect(pickJson(t, any)).toEqual({ ok: true, value: { v: 1 } });
  });
  test("accept() filters by shape", () => {
    const t = `${F}json\n{"itinerary":[]}\n${F}\n${F}json\n[1,2]\n${F}`;
    expect(pickJson(t, (v) => !Array.isArray(v))).toEqual({ ok: true, value: { itinerary: [] } });
  });
  test("an unclosed last fence that holds complete JSON still works", () => {
    expect(pickJson(`intro\n${F}json\n{"a":6}\n`, any)).toEqual({ ok: true, value: { a: 6 } });
  });
  test("a cut-off answer is reported as truncated, never imported in part", () => {
    const cut = `${F}json\n{"itinerary":[{"day_number":1,"entries":[{"title":"a"}]},{"day_number":2,"entries":[{"title":"b"`;
    expect(pickJson(cut, (v) => !!v)).toEqual({ ok: false, error: "truncated" });
    const cutNoFence = 'הנה:\n{"itinerary":[{"day_number":1,"entries":[{"title":"a"}]}, {"day_';
    expect(pickJson(cutNoFence, (v) => !!v)).toEqual({ ok: false, error: "truncated" });
  });
  test("no JSON at all, empty text", () => {
    expect(pickJson("סתם טקסט בלי רשימה", any)).toEqual({ ok: false, error: "not_found" });
    expect(pickJson("   ", any)).toEqual({ ok: false, error: "not_found" });
  });
  test("JSON-looking but broken beyond repair", () => {
    expect(pickJson(`${F}json\n{"a": 1 "b": 2}\n${F}`, any)).toEqual({ ok: false, error: "invalid" });
  });
  test("bidi marks and NBSP around and inside", () => {
    const t = `\u200F${F}json\n{\u00A0"a":\u00A07,\u200F}\n${F}`;
    expect(pickJson(t, any)).toEqual({ ok: true, value: { a: 7 } });
  });
});

describe("loose values", () => {
  test("times", () => {
    const cases = {
      "09:00": "09:00", "9:30": "09:30", "9.30": "09:30", "9am": "09:00", "9 AM": "09:00", "9:30 pm": "21:30",
      "12pm": "12:00", "12am": "00:00", "21:00-23:00": "21:00", "8 בערב": "20:00", "10 בבוקר": "10:00",
      "בבוקר": "09:00", "בצהריים": "12:00", "2 בצהריים": "14:00", "אחר הצהריים": "15:00", "אחה״צ": "15:00",
      "3 אחר הצהריים": "15:00", "בערב": "19:00", "בלילה": "21:00", "morning": "09:00", "evening": "19:00",
      "noon": "12:00", "\u200F9am": "09:00",
    };
    for (const [k, v] of Object.entries(cases)) expect([k, looseTime(k)]).toEqual([k, v]);
    for (const k of ["", "סביב 3", "TBD", "25:00", null]) expect(looseTime(k)).toBe(null);
  });
  test("day numbers and dates", () => {
    expect(looseDayNumber(3)).toBe(3);
    expect(looseDayNumber("3")).toBe(3);
    expect(looseDayNumber("יום 3")).toBe(3);
    expect(looseDayNumber("Day 12")).toBe(12);
    expect(looseDayNumber("x")).toBe(null);
    expect(looseDayNumber(2.5)).toBe(null);
    expect(looseDate("2031-05-02T10:00:00Z")).toBe("2031-05-02");
    expect(looseDate("02/05/2031")).toBe(null);
  });
  test("skip notes in plain Hebrew", () => {
    expect(skippedNoteHe({ missingName: 3, badDay: 0, invalid: 0 })).toEqual(["3 פריטים דולגו כי חסר להם שם."]);
    expect(skippedNoteHe({ missingName: 1, badDay: 2, invalid: 0 })).toEqual([
      "פריט אחד דולג כי חסר לו שם.", "2 פריטים דולגו כי היום שלהם לא קיים בטיול.",
    ]);
    expect(skippedNoteHe({ missingName: 0, badDay: 0, invalid: 0 })).toEqual([]);
  });
});

describe("parseAIResponse with dirty answers", () => {
  test("clean contract still works", () => {
    const r = paste(JSON.stringify(good));
    expect(r.error).toBeUndefined();
    expect(r.entries).toEqual([{ day_number: 1, title: "מקדש", entry_type: "attraction", time_of_day: "09:00", location_name: null, description: null, icon_emoji: defaultIcon("attraction") }]);
  });
  test("whole answer with Hebrew text before and after the fence", () => {
    const t = `מעולה! הנה המסלול:\n\n${F}json\n${JSON.stringify(good, null, 2)}\n${F}\n\nרוצים שאוסיף עוד?`;
    expect(paste(t).entries.length).toBe(1);
  });
  test("trailing commas, comments and smart quotes together", () => {
    const t = `${F}json\n{\n  // יום ראשון\n  \u201Citinerary\u201D: [\n    {"day_number": 1, "entries": [\n      {"title": "שוק", "time_of_day": "9am",},\n    ],},\n  ],\n}\n${F}`;
    const r = paste(t);
    expect(r.error).toBeUndefined();
    expect(r.entries[0]).toMatchObject({ title: "שוק", time_of_day: "09:00" });
  });
  test("bidi marks and NBSP copied from an RTL chat", () => {
    const t = `\u200F${F}json\n{\u00A0"itinerary":\u00A0[{"day_number":\u00A02,"entries":[{"title":"\u200Fגן"}]}]}\n${F}`;
    const r = paste(t);
    expect(r.entries).toHaveLength(1);
    expect(r.entries[0]).toMatchObject({ day_number: 2, title: "גן" });
  });
  test("root array of days", () => {
    const r = paste(JSON.stringify([day(1, [{ title: "a" }]), day(2, [{ title: "b" }])]));
    expect(r.entries.map((e) => [e.day_number, e.title])).toEqual([[1, "a"], [2, "b"]]);
  });
  test("root array of entries that carry their own day or date", () => {
    const r = paste(JSON.stringify([{ title: "a", day_number: 2 }, { title: "b", date: "2031-05-03" }, { title: "c", day_number: 2 }]));
    expect(r.entries.map((e) => [e.day_number, e.title])).toEqual([[2, "a"], [2, "c"], [3, "b"]]);
  });
  test("root array of entries without a day goes to the single day in day import", () => {
    const r = parseAIResponse(JSON.stringify([{ title: "a" }, { title: "b" }]), [2], { loose: true });
    expect(r.entries.map((e) => e.day_number)).toEqual([2, 2]);
    expect(paste(JSON.stringify([{ title: "a" }])).error).toBeTruthy();
  });
  test("root array of places", () => {
    const r = paste(JSON.stringify([{ name: "Ichiran", type: "restaurant", city: "Tokyo" }]));
    expect(r.recs).toHaveLength(1);
    expect(r.recs[0]).toMatchObject({ name: "Ichiran", type: "food" });
  });
  test('"days" and "places" instead of the contract keys', () => {
    const r = paste(JSON.stringify({ days: [day(1, [{ title: "a" }])], places: [{ name: "p" }] }));
    expect(r.entries).toHaveLength(1);
    expect(r.recs).toHaveLength(1);
  });
  test("date instead of day_number", () => {
    const r = paste(JSON.stringify({ itinerary: [{ date: "2031-05-02", entries: [{ title: "a" }] }] }));
    expect(r.entries[0].day_number).toBe(2);
  });
  test("date wins over a conflicting day_number", () => {
    const r = paste(JSON.stringify({ itinerary: [{ day_number: 1, date: "2031-05-03", entries: [{ title: "a" }] }] }));
    expect(r.entries[0].day_number).toBe(3);
  });
  test('"יום 3" as day_number', () => {
    expect(paste(JSON.stringify({ itinerary: [day("יום 3", [{ title: "a" }])] })).entries[0].day_number).toBe(3);
  });
  test("a date outside the trip and an unknown day are skipped with a reason", () => {
    const r = paste(JSON.stringify({ itinerary: [{ date: "2031-06-01", entries: [{ title: "a" }, { title: "b" }] }, day(9, [{ title: "c" }]), day(1, [{ title: "d" }])] }));
    expect(r.entries.map((e) => e.title)).toEqual(["d"]);
    expect(r.skippedBy).toEqual({ missingName: 0, badDay: 3, invalid: 0 });
    expect(r.skipped).toBe(3);
  });
  test("items without a name are counted as missing a name", () => {
    const r = paste(JSON.stringify({ itinerary: [day(1, [{ title: "" }, { title: "ok" }, { description: "no title" }])], recommendations: [{ name: " " }, { name: "x" }] }));
    expect(r.entries).toHaveLength(1);
    expect(r.recs).toHaveLength(1);
    expect(r.skippedBy).toEqual({ missingName: 3, badDay: 0, invalid: 0 });
    expect(skippedNoteHe(r.skippedBy)).toEqual(["3 פריטים דולגו כי חסר להם שם."]);
  });
  test("Hebrew and English time words", () => {
    const r = paste(JSON.stringify({ itinerary: [day(1, [{ title: "a", time_of_day: "בבוקר" }, { title: "b", time_of_day: "8 בערב" }, { title: "c", time_of_day: "3pm" }, { title: "d", time_of_day: "אחה״צ" }, { title: "e", time_of_day: "מתי שבא" }])] }));
    expect(r.entries.map((e) => e.time_of_day)).toEqual(["09:00", "20:00", "15:00", "15:00", null]);
  });
  test("two blocks: a first draft and a corrected one; the last valid one is imported", () => {
    const first = { itinerary: [day(1, [{ title: "ישן" }])] };
    const second = { itinerary: [day(1, [{ title: "חדש" }])] };
    const t = `טיוטה:\n${F}json\n${JSON.stringify(first)}\n${F}\nגרסה מתוקנת:\n${F}json\n${JSON.stringify(second)}\n${F}`;
    expect(paste(t).entries.map((e) => e.title)).toEqual(["חדש"]);
  });
  test("a cut-off answer asks to continue, in plain Hebrew", () => {
    const t = `${F}json\n{"itinerary":[{"day_number":1,"entries":[{"title":"a"},{"title":"b","descr`;
    const r = paste(t);
    expect(r.error).toBe(JSON_ERROR_HE.truncated);
    expect(r.error).toBe("נראה שהתשובה נקטעה. כתבו ל-AI 'המשך' והדביקו את שתי ההודעות יחד.");
    expect(r.entries).toEqual([]);
  });
  test("no list in the answer", () => {
    const r = paste("בטח! אשמח לעזור לתכנן את הטיול. מה תאריכי הטיסה שלכם?");
    expect(r.error).toBe("לא מצאנו את הרשימה בתשובה. ודאו שהעתקתם את כל התשובה, כולל החלק שבסוף.");
  });
  test("JSON of another shape", () => {
    expect(paste('{"answer": "yes", "count": 3}').error).toBe(JSON_ERROR_HE.format);
  });
  test("a list with nothing to import", () => {
    expect(paste('{"itinerary": [], "recommendations": []}').error).toBe(JSON_ERROR_HE.empty);
  });
});

describe("strict mode (chat API path) stays strict", () => {
  test("no fuzzy times or day text without loose", () => {
    const r = parseAIResponse(JSON.stringify({ itinerary: [day(1, [{ title: "a", time_of_day: "9am" }, { title: "b", time_of_day: "בבוקר" }, { title: "c", time_of_day: "09:30" }])] }), [1]);
    expect(r.entries.map((e) => e.time_of_day)).toEqual([null, null, "09:30"]);
    expect(parseAIResponse(JSON.stringify({ itinerary: [day("יום 1", [{ title: "a" }])] }), [1]).entries).toEqual([]);
  });
});

describe("other paste parsers share the extraction", () => {
  test("extractJsonBlock returns the last JSON value as text", () => {
    expect(JSON.parse(extractJsonBlock(`x ${F}json\n{"a":1,}\n${F}`))).toEqual({ a: 1 });
    expect(extractJsonBlock("nothing")).toBe(null);
  });
  test("checklist: dirty answer, root array, cut-off and missing list", () => {
    const t = `הנה המשימות:\n${F}json\n{\u201Cchecklist\u201D: [{"title": "דרכון",}, ],}\n${F}`;
    expect(parseChecklistImport(t).rows.map((r) => r.title)).toEqual(["דרכון"]);
    expect(parseChecklistImport('[{"title":"ביטוח"}]').rows.map((r) => r.title)).toEqual(["ביטוח"]);
    expect(parseChecklistImport(`${F}json\n{"checklist":[{"title":"a"},{"ti`).error).toBe(JSON_ERROR_HE.truncated);
    expect(parseChecklistImport('{"version":1}').error).toBe(JSON_ERROR_HE.format);
    expect(parseChecklistImport("hello").error).toBe(JSON_ERROR_HE.not_found);
  });
  test("normalizeImportRoot rejects shapes it cannot read", () => {
    expect(normalizeImportRoot([1, 2])).toBe(null);
    expect(normalizeImportRoot({ foo: [] })).toBe(null);
    expect(normalizeImportRoot([])).toBe(null);
  });
});
