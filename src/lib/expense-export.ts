/**
 * Pure helpers for exporting a trip's expenses to a CSV file (client-side only).
 *
 * Builds the rows (trip day, city and prepaid/after classification with the same
 * rules as the budget page — see budget-daily.ts), escapes them as RFC 4180 CSV
 * with a UTF-8 BOM so Excel opens Hebrew correctly, and makes a safe file name.
 * Numbers stay plain numbers (no currency sign, no thousands separators) so the
 * file can be summed in a spreadsheet. Nothing here touches the network or DOM.
 */
import { buildTripDays, isoToDayNum, tripSpan } from "./budget-daily";

export type ExportExpense = {
  id: string;
  expense_date: string;
  category: string;
  description: string | null;
  location_name: string | null;
  amount_ils: number | string;
  amount_foreign: number | string | null;
  foreign_currency: string | null;
  linked_recommendation_id?: string | null;
  linked_hotel_id?: string | null;
  created_at?: string | null;
};

export type ExpenseClass = "during" | "prepaid" | "after";

export const CLASS_LABELS: Record<ExpenseClass, string> = {
  during: "במהלך הטיול",
  prepaid: "שולם מראש",
  after: "אחרי הטיול",
};

/**
 * Same split as prepaidExpenses (budget-daily.ts): before the trip or dated after
 * today → prepaid ("beforeTrip" / "upcoming"); after the trip end up to today →
 * after; everything else (inside the trip, up to today) → during. Without trip
 * dates nothing is prepaid, as on the budget page.
 */
export function classifyExpense(date: string, start: string | null | undefined, end: string | null | undefined, today: string): ExpenseClass {
  const span = tripSpan(start, end);
  const t = isoToDayNum(today);
  if (!span || t == null) return "during";
  const n = isoToDayNum(date);
  if (n == null || n < span.s) return "prepaid";
  if (n > t) return "prepaid";
  if (n > span.e) return "after";
  return "during";
}

/** "2026-11-28" (or a timestamp starting with it) -> "28/11/2026"; "" when invalid. */
export function formatDmy(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

/** Local calendar date of a timestamp as "DD/MM/YYYY"; "" when missing or invalid. */
export function formatTimestampDmy(ts: string | null | undefined): string {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
}

const num = (v: number | string | null | undefined): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** Rounds to `digits` decimals without float noise; -0 becomes 0. */
export function roundTo(n: number, digits: number): number {
  const f = 10 ** digits;
  const r = Math.round((n + Number.EPSILON * Math.sign(n)) * f) / f;
  return Object.is(r, -0) ? 0 : r;
}

export type ExportCell = string | number | null;

export type ExportContext = {
  start: string | null | undefined;
  end: string | null | undefined;
  /** "YYYY-MM-DD" in the user's local time zone. */
  today: string;
  /** Itinerary day label per date (itinerary_days.city_label), as on the budget page. */
  cityByDate: Record<string, string | null | undefined>;
  flightDates?: ReadonlySet<string>;
  country?: string | null;
  categoryLabels: Record<string, string>;
  recNames: Record<string, string>;
  hotelNames: Record<string, string>;
  /** Base currency code (amount_ils holds amounts in it); default ILS. */
  baseCurrency?: string;
};

/** "₪" for ILS, otherwise the currency code, for the column headers. */
export function baseSymbol(code: string | undefined): string {
  const c = (code || "ILS").toUpperCase();
  return c === "ILS" ? "₪" : c;
}

export function exportHeaders(baseCurrency?: string): string[] {
  const sym = baseSymbol(baseCurrency);
  return [
    "תאריך",
    "יום בטיול",
    "עיר",
    "קטגוריה",
    "תיאור",
    "מקום",
    `סכום ${sym}`,
    "סכום מקורי",
    "מטבע",
    "שער",
    "מקושר ל",
    "סיווג",
    "נוצר בתאריך",
  ];
}

/** Column index of the base-currency amount (the summary row puts its total there). */
export const AMOUNT_COL = 6;

/** Date ascending, then creation time ascending, then id, without mutating the input. */
export function sortForExport<T extends ExportExpense>(expenses: readonly T[]): T[] {
  const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...expenses].sort(
    (a, b) => cmp(a.expense_date, b.expense_date) || cmp(a.created_at ?? "", b.created_at ?? "") || cmp(a.id, b.id),
  );
}

/** Name of what an expense is linked to: the recommendation, else the hotel; a generic word when the name is not loaded. */
export function linkedName(x: ExportExpense, recNames: Record<string, string>, hotelNames: Record<string, string>): string {
  if (x.linked_recommendation_id) return recNames[x.linked_recommendation_id]?.trim() || "המלצה";
  if (x.linked_hotel_id) return hotelNames[x.linked_hotel_id]?.trim() || "מלון";
  return "";
}

export type ExportTable = { headers: string[]; rows: ExportCell[][]; total: number };

/**
 * One row per expense (sorted by date, then creation time) in the column order
 * of exportHeaders, then a summary row with the base-currency total. The trip
 * day and city come from buildTripDays, so they match the budget page.
 */
export function buildExportTable(expenses: readonly ExportExpense[], ctx: ExportContext): ExportTable {
  const days = buildTripDays({
    expenses: expenses.map((x) => ({ expense_date: x.expense_date, category: x.category, amount_ils: x.amount_ils })),
    start: ctx.start,
    end: ctx.end,
    today: ctx.today,
    cityByDate: ctx.cityByDate,
    flightDates: ctx.flightDates,
    country: ctx.country,
  });
  const dayByDate = new Map(days.map((d) => [d.date, d]));
  let total = 0;
  const rows: ExportCell[][] = sortForExport(expenses).map((x) => {
    const n = isoToDayNum(x.expense_date);
    const day = n == null ? undefined : dayByDate.get(x.expense_date.slice(0, 10));
    const amount = num(x.amount_ils) ?? 0;
    total += amount;
    const foreign = num(x.amount_foreign);
    const currency = (x.foreign_currency ?? "").trim().toUpperCase();
    const hasForeign = foreign != null && currency !== "";
    const rate = hasForeign && foreign !== 0 ? roundTo(amount / foreign, 4) : null;
    return [
      formatDmy(x.expense_date),
      day ? day.dayNumber : null,
      day?.city ?? "",
      ctx.categoryLabels[x.category] ?? x.category,
      x.description ?? "",
      x.location_name ?? "",
      roundTo(amount, 2),
      hasForeign ? roundTo(foreign, 2) : null,
      hasForeign ? currency : "",
      rate,
      linkedName(x, ctx.recNames, ctx.hotelNames),
      CLASS_LABELS[classifyExpense(x.expense_date, ctx.start, ctx.end, ctx.today)],
      formatTimestampDmy(x.created_at),
    ];
  });
  total = roundTo(total, 2);
  const summary: ExportCell[] = Array(exportHeaders().length).fill(null);
  summary[0] = `סה"כ ${baseSymbol(ctx.baseCurrency)}`;
  summary[AMOUNT_COL] = total;
  rows.push(summary);
  return { headers: exportHeaders(ctx.baseCurrency), rows, total };
}

// ---------------------------------------------------------------- CSV

/** Text that a spreadsheet would run as a formula (CSV injection). */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * One CSV field. Numbers are written plainly ("1234.5"); text that starts like
 * a formula gets a leading apostrophe; a field with a comma, quote or line
 * break is quoted, with inner quotes doubled (RFC 4180).
 */
export function csvField(v: ExportCell): string {
  if (v == null) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  let s = v;
  if (FORMULA_START.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const CSV_BOM = "﻿";

/** UTF-8 BOM + header + rows, comma separated, CRLF line ends. */
export function toCsv(headers: readonly string[], rows: readonly ExportCell[][]): string {
  return CSV_BOM + [headers, ...rows].map((r) => r.map(csvField).join(",")).join("\r\n") + "\r\n";
}

// ---------------------------------------------------------------- file name

/** Characters not allowed in file names on Windows/macOS/iOS, plus control characters. */
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g;

/** A trip title safe for a file name: forbidden characters dropped, spaces to "-", at most 60 characters. */
export function safeFileNamePart(s: string | null | undefined, fallback = "טיול"): string {
  const cleaned = (s ?? "")
    .replace(FORBIDDEN, "")
    .trim()
    .replace(/\s+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 60)
    .replace(/[.-]+$/, "");
  return cleaned || fallback;
}

/** "TravelWay-{trip}-הוצאות-{YYYY-MM-DD}.{ext}" */
export function exportFileName(tripTitle: string | null | undefined, todayIso: string, ext: "csv" | "xlsx"): string {
  return `TravelWay-${safeFileNamePart(tripTitle)}-הוצאות-${todayIso.slice(0, 10)}.${ext}`;
}

// ---------------------------------------------------------------- share MIME

/**
 * MIME type of the exported file. Exactly "text/csv", with no parameters:
 * Chrome's Web Share checks a file's type against a fixed allow-list by exact
 * string, so "text/csv;charset=utf-8" is refused (share() rejects with
 * NotAllowedError) even though canShare() said yes. UTF-8 is carried by the BOM.
 */
export const CSV_MIME = "text/csv";

// ---------------------------------------------------------------- preview

/** Column of the classification label (see exportHeaders). */
export const CLASS_COL = 11;
/** Most rows the on-screen preview shows; the file always has all of them. */
export const PREVIEW_LIMIT = 200;

export type ExportPreview = {
  fileName: string;
  headers: string[];
  /** Expense rows shown on screen (at most `limit`), exactly as in the file. */
  rows: ExportCell[][];
  /** The file's last row (total). */
  summary: ExportCell[];
  /** Expense rows in the file (summary row excluded). */
  count: number;
  /** Expense rows in the file that the preview does not show. */
  hiddenCount: number;
  total: number;
  /** Sum of the rows classified "שולם מראש". */
  prepaidTotal: number;
};

/** Screen model of the file, read off the very rows that make the CSV (no second calculation). */
export function buildPreview(table: ExportTable, fileName: string, limit = PREVIEW_LIMIT): ExportPreview {
  const body = table.rows.slice(0, -1);
  const summary = table.rows[table.rows.length - 1] ?? [];
  let prepaid = 0;
  for (const r of body) {
    const a = r[AMOUNT_COL];
    if (r[CLASS_COL] === CLASS_LABELS.prepaid && typeof a === "number") prepaid += a;
  }
  const shown = body.slice(0, Math.max(0, limit));
  return {
    fileName,
    headers: table.headers,
    rows: shown,
    summary,
    count: body.length,
    hiddenCount: body.length - shown.length,
    total: table.total,
    prepaidTotal: roundTo(prepaid, 2),
  };
}

/** Text shown in a preview cell: the same value the CSV holds, unescaped. */
export function previewCell(v: ExportCell): string {
  return v == null ? "" : typeof v === "number" ? (Number.isFinite(v) ? String(v) : "") : v;
}

// ---------------------------------------------------------------- TSV (clipboard)

/**
 * One tab-separated field for pasting into Google Sheets / Excel: numbers plain,
 * tabs and line breaks become spaces (a paste would split the row), and text
 * that starts like a formula gets the same leading apostrophe as the CSV.
 */
export function tsvField(v: ExportCell): string {
  if (v == null) return "";
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  const s = v.replace(/\r\n|[\t\r\n]/g, " ");
  return FORMULA_START.test(v) ? `'${s}` : s;
}

/** Header + rows as tab-separated text (no BOM), LF line ends. */
export function toTsv(headers: readonly string[], rows: readonly ExportCell[][]): string {
  return [headers, ...rows].map((r) => r.map(tsvField).join("\t")).join("\n");
}
