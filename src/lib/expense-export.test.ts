// @ts-nocheck -- run with `bun test`; bun:test types are not installed (no new deps).
import { describe, expect, test } from "bun:test";
import {
  buildExportTable,
  buildPreview,
  CSV_MIME,
  previewCell,
  toTsv,
  tsvField,
  classifyExpense,
  csvField,
  CSV_BOM,
  exportFileName,
  exportHeaders,
  formatDmy,
  safeFileNamePart,
  sortForExport,
  toCsv,
} from "./expense-export";
// Inline copy: another test file mocks ./constants with mock.module, so it is not imported here.
const CATEGORY_LABELS = { food: "אוכל", attraction: "אטרקציה", transport: "תחבורה", shopping: "קניות", accommodation: "לינה", other: "אחר" };

const start = "2026-11-17";
const end = "2026-11-21";
const today = "2026-11-19";

const ex = (o) => ({
  id: o.id,
  expense_date: o.date,
  category: o.category ?? "food",
  description: o.description ?? null,
  location_name: o.location ?? null,
  amount_ils: o.ils,
  amount_foreign: o.foreign ?? null,
  foreign_currency: o.currency ?? null,
  linked_recommendation_id: o.rec ?? null,
  linked_hotel_id: o.hotel ?? null,
  created_at: o.created ?? `${o.date}T12:00:00Z`,
});

const ctx = {
  start,
  end,
  today,
  cityByDate: { "2026-11-17": "טיסה ליפן", "2026-11-18": "Tokyo — Shibuya", "2026-11-19": "Tokyo → Kyoto — Fushimi" },
  flightDates: new Set(["2026-11-17"]),
  country: "יפן",
  categoryLabels: CATEGORY_LABELS,
  recNames: { r1: "Ichiran Shibuya" },
  hotelNames: { h1: "Hotel Gracery" },
};

describe("classifyExpense — same split as prepaidExpenses", () => {
  test("before the trip is prepaid", () => expect(classifyExpense("2026-09-01", start, end, today)).toBe("prepaid"));
  test("inside the trip up to today is during", () => {
    expect(classifyExpense(start, start, end, today)).toBe("during");
    expect(classifyExpense(today, start, end, today)).toBe("during");
  });
  test("a later trip day (booked ahead) is prepaid", () => expect(classifyExpense("2026-11-20", start, end, today)).toBe("prepaid"));
  test("after the trip, up to today, is after", () => expect(classifyExpense("2026-11-25", start, end, "2026-11-30")).toBe("after"));
  test("without trip dates nothing is prepaid", () => expect(classifyExpense("2026-01-01", null, null, today)).toBe("during"));
});

describe("csvField — escaping", () => {
  test("plain Hebrew stays as is", () => expect(csvField("ראמן ליד התחנה")).toBe("ראמן ליד התחנה"));
  test("comma is quoted", () => expect(csvField("סושי, ראמן")).toBe('"סושי, ראמן"'));
  test("quotes are doubled", () => expect(csvField('מסעדת "הדג"')).toBe('"מסעדת ""הדג"""'));
  test("line breaks are quoted", () => expect(csvField("שורה 1\nשורה 2")).toBe('"שורה 1\nשורה 2"'));
  test("numbers are plain, no separators", () => {
    expect(csvField(12345.5)).toBe("12345.5");
    expect(csvField(-20)).toBe("-20");
  });
  test("null is empty", () => expect(csvField(null)).toBe(""));
  test("text that looks like a formula is neutralised", () => {
    expect(csvField("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvField("+972")).toBe("'+972");
  });
});

describe("buildExportTable", () => {
  const expenses = [
    ex({ id: "c", date: "2026-11-19", ils: 52.3, foreign: 2500, currency: "jpy", description: 'ראמן, "טוב"\nמאוד', location: "Kyoto", rec: "r1", created: "2026-11-19T15:00:00Z" }),
    ex({ id: "a", date: "2026-09-01", ils: 4200, category: "transport", description: "טיסות" }),
    ex({ id: "b", date: "2026-11-19", ils: 30, description: "קפה", created: "2026-11-19T08:00:00Z" }),
    ex({ id: "d", date: "2026-11-20", ils: 900, category: "accommodation", hotel: "h1" }),
    ex({ id: "e", date: "2026-11-18", ils: 10, rec: "missing" }),
  ];
  const t = buildExportTable(expenses, ctx);

  test("headers in the requested order", () => {
    expect(t.headers).toEqual(["תאריך", "יום בטיול", "עיר", "קטגוריה", "תיאור", "מקום", "סכום ₪", "סכום מקורי", "מטבע", "שער", "מקושר ל", "סיווג", "נוצר בתאריך"]);
  });

  test("sorted by date, then creation time", () => {
    expect(t.rows.slice(0, -1).map((r) => r[4])).toEqual(["טיסות", "", "קפה", 'ראמן, "טוב"\nמאוד', ""]);
  });

  test("prepaid expense before the trip: no day, no city", () => {
    expect(t.rows[0]).toEqual(["01/09/2026", null, "", "תחבורה", "טיסות", "", 4200, null, "", null, "", "שולם מראש", "01/09/2026"]);
  });

  test("expense without foreign currency leaves amount/currency/rate empty", () => {
    const row = t.rows[2];
    expect(row[7]).toBeNull();
    expect(row[8]).toBe("");
    expect(row[9]).toBeNull();
  });

  test("foreign expense: original amount, currency upper-cased, rate, linked rec, transit city", () => {
    const row = t.rows[3];
    expect(row.slice(0, 4)).toEqual(["19/11/2026", 3, "Kyoto", "אוכל"]);
    expect(row.slice(6, 12)).toEqual([52.3, 2500, "JPY", 0.0209, "Ichiran Shibuya", "במהלך הטיול"]);
  });

  test("linked hotel name, future trip day is prepaid", () => {
    const row = t.rows[4];
    expect(row[1]).toBe(4);
    expect(row[10]).toBe("Hotel Gracery");
    expect(row[11]).toBe("שולם מראש");
  });

  test("unknown linked recommendation gets a generic word", () => expect(t.rows[1][10]).toBe("המלצה"));

  test("summary row with the total", () => {
    const last = t.rows[t.rows.length - 1];
    expect(last[0]).toBe('סה"כ ₪');
    expect(last[6]).toBe(5192.3);
    expect(t.total).toBe(5192.3);
  });

  test("non-ILS base currency changes the headers", () => {
    expect(exportHeaders("usd")[6]).toBe("סכום USD");
  });

  test("does not mutate the input order", () => {
    sortForExport(expenses);
    expect(expenses.map((x) => x.id)).toEqual(["c", "a", "b", "d", "e"]);
  });
});

describe("toCsv", () => {
  const t = buildExportTable([ex({ id: "x", date: "2026-11-18", ils: 1234.5, description: "א, ב" })], ctx);
  const csv = toCsv(t.headers, t.rows);
  test("starts with a UTF-8 BOM and uses CRLF", () => {
    expect(csv.startsWith(CSV_BOM + "תאריך,יום בטיול,")).toBe(true);
    expect(csv.split("\r\n")).toHaveLength(4); // header, row, total, trailing ""
  });
  test("row content", () => {
    expect(csv.split("\r\n")[1]).toBe('18/11/2026,2,Tokyo,אוכל,"א, ב",,1234.5,,,,,במהלך הטיול,18/11/2026');
    expect(csv.split("\r\n")[2]).toBe('"סה""כ ₪",,,,,,1234.5,,,,,,');
  });
});

describe("file name", () => {
  test("format", () => expect(exportFileName("יפן 2026", "2026-12-09", "csv")).toBe("TravelWay-יפן-2026-הוצאות-2026-12-09.csv"));
  test("forbidden characters removed", () => expect(safeFileNamePart('a/b\\c:d*e?f"g<h>i|j')).toBe("abcdefghij"));
  test("empty title falls back", () => expect(exportFileName("  ///  ", "2026-12-09", "xlsx")).toBe("TravelWay-טיול-הוצאות-2026-12-09.xlsx"));
  test("long titles are capped", () => expect(safeFileNamePart("א".repeat(100)).length).toBe(60));
});

describe("formatDmy", () => {
  test("ISO date", () => expect(formatDmy("2026-01-05")).toBe("05/01/2026"));
  test("invalid", () => expect(formatDmy("x")).toBe(""));
});

describe("CSV_MIME", () => {
  test("no parameters (Chrome's share allow-list compares the exact type)", () => expect(CSV_MIME).toBe("text/csv"));
});

describe("buildPreview — screen model from the file rows", () => {
  const many = Array.from({ length: 205 }, (_, i) =>
    ex({ id: `m${String(i).padStart(3, "0")}`, date: i < 5 ? "2026-09-01" : "2026-11-18", ils: 10, category: i < 5 ? "transport" : "food" }),
  );
  const table = buildExportTable(many, ctx);
  const p = buildPreview(table, "f.csv");

  test("count excludes the summary row", () => expect(p.count).toBe(205));
  test("cut at 200, with the rest counted", () => {
    expect(p.rows).toHaveLength(200);
    expect(p.hiddenCount).toBe(5);
  });
  test("rows are the very file rows", () => {
    expect(p.rows[0]).toBe(table.rows[0]);
    expect(p.summary).toBe(table.rows[table.rows.length - 1]);
  });
  test("total and prepaid total", () => {
    expect(p.total).toBe(2050);
    expect(p.prepaidTotal).toBe(50);
  });
  test("small file: nothing hidden, prepaid 0", () => {
    const q = buildPreview(buildExportTable([ex({ id: "z", date: "2026-11-18", ils: 7.5 })], ctx), "g.csv");
    expect(q).toMatchObject({ count: 1, hiddenCount: 0, total: 7.5, prepaidTotal: 0, fileName: "g.csv" });
  });
  test("custom limit", () => expect(buildPreview(table, "f.csv", 3).rows).toHaveLength(3));
  test("cells shown as in the file", () => {
    expect(previewCell(null)).toBe("");
    expect(previewCell(-50)).toBe("-50");
    expect(previewCell('a, "b"')).toBe('a, "b"');
  });
});

describe("toTsv — clipboard for Google Sheets", () => {
  test("tabs, no BOM, numbers plain (negative too)", () => {
    expect(toTsv(["א", "ב"], [["x", -50], [null, 1234.5]])).toBe("א\tב\nx\t-50\n\t1234.5");
  });
  test("tabs and line breaks inside text become spaces", () => expect(tsvField("a\tb\r\nc\nd")).toBe("a b c d"));
  test("formula-looking text is neutralised, numbers are not", () => {
    expect(tsvField("=SUM(A1)")).toBe("'=SUM(A1)");
    expect(tsvField(-50)).toBe("-50");
  });
});
