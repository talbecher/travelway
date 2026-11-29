/**
 * Pure helpers for the budget page's per-day spending view.
 *
 * Dates are handled as plain "YYYY-MM-DD" strings and converted with integer
 * civil-day arithmetic only — never through `Date` — so no time zone can
 * shift an expense onto a neighbouring day.
 */

export type DailyExpenseInput = {
  expense_date: string;
  category: string;
  amount_ils: number | string;
};

export type DayBucket = {
  date: string;
  /** 1-based day of the range. */
  dayNumber: number;
  total: number;
  byCategory: Record<string, number>;
  count: number;
};

export type DailyMetrics = {
  /** Sum of the amounts inside the range. */
  rangeTotal: number;
  maxDay: DayBucket | null;
  /** Range days up to and including `today`. */
  passedDays: number;
  /** Average over passed days; null before the range starts. */
  average: number | null;
};

/** Hard cap so a bad date range can never render thousands of bars. */
export const MAX_RANGE_DAYS = 400;

const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})/;

/** Days since 1970-01-01 for a civil date (Howard Hinnant's algorithm). */
export function isoToDayNum(iso: string | null | undefined): number | null {
  const m = ISO_RE.exec(iso ?? "");
  if (!m) return null;
  let y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  y -= mo <= 2 ? 1 : 0;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (mo + (mo > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

export function dayNumToIso(n: number): string {
  const z = n + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const m = mp + (mp < 10 ? 3 : -9);
  const y = yoe + era * 400 + (m <= 2 ? 1 : 0);
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** "2026-11-28" -> "28.11" */
export function shortDayLabel(iso: string): string {
  const m = ISO_RE.exec(iso);
  return m ? `${Number(m[3])}.${Number(m[2])}` : iso;
}

/**
 * The trip's date range when valid; otherwise the span of the expense dates.
 * Returns null when nothing usable exists.
 */
export function dailyRange(
  start: string | null | undefined,
  end: string | null | undefined,
  expenses: DailyExpenseInput[],
): { from: string; to: string } | null {
  const s = isoToDayNum(start);
  const e = isoToDayNum(end);
  if (s != null && e != null && s <= e) {
    return { from: dayNumToIso(s), to: dayNumToIso(Math.min(e, s + MAX_RANGE_DAYS - 1)) };
  }
  let min: number | null = null;
  let max: number | null = null;
  for (const x of expenses) {
    const n = isoToDayNum(x.expense_date);
    if (n == null) continue;
    if (min == null || n < min) min = n;
    if (max == null || n > max) max = n;
  }
  if (min == null || max == null) return null;
  return { from: dayNumToIso(min), to: dayNumToIso(Math.min(max, min + MAX_RANGE_DAYS - 1)) };
}

/** One bucket per day from `from` to `to` inclusive, empty days included. */
export function buildDailyBuckets(expenses: DailyExpenseInput[], from: string, to: string): DayBucket[] {
  const s = isoToDayNum(from);
  const e = isoToDayNum(to);
  if (s == null || e == null || e < s) return [];
  const len = Math.min(e - s + 1, MAX_RANGE_DAYS);
  const buckets: DayBucket[] = Array.from({ length: len }, (_, i) => ({
    date: dayNumToIso(s + i),
    dayNumber: i + 1,
    total: 0,
    byCategory: {},
    count: 0,
  }));
  for (const x of expenses) {
    const n = isoToDayNum(x.expense_date);
    if (n == null) continue;
    const i = n - s;
    if (i < 0 || i >= len) continue;
    const amount = Number(x.amount_ils);
    if (!Number.isFinite(amount)) continue;
    const b = buckets[i];
    b.total += amount;
    b.byCategory[x.category] = (b.byCategory[x.category] ?? 0) + amount;
    b.count += 1;
  }
  return buckets;
}

/** Expenses that fall outside the charted range (e.g. flights booked months earlier). */
export function outsideRange(expenses: DailyExpenseInput[], from: string, to: string): { count: number; total: number } {
  const s = isoToDayNum(from);
  const e = isoToDayNum(to);
  let count = 0;
  let total = 0;
  for (const x of expenses) {
    const n = isoToDayNum(x.expense_date);
    if (n != null && s != null && e != null && n >= s && n <= e) continue;
    count += 1;
    const amount = Number(x.amount_ils);
    if (Number.isFinite(amount)) total += amount;
  }
  return { count, total };
}

export function dailyMetrics(buckets: DayBucket[], today: string): DailyMetrics {
  let rangeTotal = 0;
  let maxDay: DayBucket | null = null;
  let passedDays = 0;
  let passedTotal = 0;
  const t = isoToDayNum(today);
  for (const b of buckets) {
    rangeTotal += b.total;
    if (b.total > 0 && (!maxDay || b.total > maxDay.total)) maxDay = b;
    const n = isoToDayNum(b.date);
    if (t != null && n != null && n <= t) {
      passedDays += 1;
      passedTotal += b.total;
    }
  }
  return { rangeTotal, maxDay, passedDays, average: passedDays > 0 ? passedTotal / passedDays : null };
}

/**
 * Index window [start, end) of at most `size` days, ending at `today` when it
 * is inside the range, at the last day after the trip, at the first `size`
 * days before it.
 */
export function defaultWindow(buckets: DayBucket[], today: string, size = 14): { start: number; end: number } {
  const len = buckets.length;
  if (len <= size) return { start: 0, end: len };
  const s = isoToDayNum(buckets[0].date)!;
  const t = isoToDayNum(today);
  const anchor = t == null ? len - 1 : Math.max(0, Math.min(len - 1, t - s));
  const start = Math.max(0, Math.min(len - size, anchor - size + 1));
  return { start, end: start + size };
}

/** Category keys present in the buckets, known order first, then extras. */
export function categoriesInBuckets(buckets: DayBucket[], knownOrder: string[]): string[] {
  const seen = new Set<string>();
  for (const b of buckets) for (const [k, v] of Object.entries(b.byCategory)) if (v !== 0) seen.add(k);
  const known = knownOrder.filter((k) => seen.has(k));
  const extra = [...seen].filter((k) => !knownOrder.includes(k)).sort();
  return [...known, ...extra];
}
