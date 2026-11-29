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

/** Hard cap so a bad date range can never produce thousands of rows. */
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

/** "2026-11-28" -> "28.11", "2026-01-05" -> "05.01" */
export function shortDayLabel(iso: string): string {
  const m = ISO_RE.exec(iso);
  return m ? `${m[3]}.${m[2]}` : iso;
}

function amountOf(x: DailyExpenseInput): number {
  const n = Number(x.amount_ils);
  return Number.isFinite(n) ? n : 0;
}

/** Trip date span as day numbers; null when the dates are missing or inverted. */
export function tripSpan(start: string | null | undefined, end: string | null | undefined): { s: number; e: number; length: number } | null {
  const s = isoToDayNum(start);
  const e0 = isoToDayNum(end);
  if (s == null || e0 == null || e0 < s) return null;
  const e = Math.min(e0, s + MAX_RANGE_DAYS - 1);
  return { s, e, length: e - s + 1 };
}

function inSpan(iso: string, span: { s: number; e: number } | null): boolean {
  const n = isoToDayNum(iso);
  return span != null && n != null && n >= span.s && n <= span.e;
}

// ---------------------------------------------------------------- cities

const CITY_SPLIT = /\s*(?:→|->|⟶|⇒|←|<-)\s*/;

/** "Kawaguchiko → Kyoto" -> ["Kawaguchiko", "Kyoto"] */
export function splitCities(label: string | null | undefined): string[] {
  return (label ?? "").split(CITY_SPLIT).map((c) => c.trim()).filter(Boolean);
}

/**
 * The city a day is counted under: the last city of a transit label (where the
 * day ends). Arrows written as "←" are read in reverse, so the destination wins.
 */
export function primaryCity(label: string | null | undefined): string | null {
  const parts = splitCities(label);
  if (parts.length === 0) return null;
  return /←|<-/.test(label ?? "") ? parts[0] : parts[parts.length - 1];
}

/** " — " / " – " separates the city from the day's title in itinerary labels. */
const TITLE_SPLIT = /\s+[—–]\s+/;

/**
 * City name from a full day label:
 *   "Tokyo — Meiji Jingu, Harajuku"           -> "Tokyo"
 *   "Kawaguchiko → Kyoto — Fushimi Inari"     -> "Kyoto"
 *   "Kawaguchiko → Kyoto"                     -> "Kyoto"
 * The part before the first dash is the place; a transit day counts under its
 * destination (see primaryCity).
 */
export function extractCity(label: string | null | undefined): string | null {
  const head = (label ?? "").split(TITLE_SPLIT)[0];
  return primaryCity(head);
}

// ---------------------------------------------------------------- pace

export type PacePhase = "before" | "during" | "after" | "unknown";
export type PaceStatus = "good" | "warn" | "over";

export type Pace = {
  phase: PacePhase;
  /** Expenses dated inside the trip and on or before today (the average's numerator). */
  inTripTotal: number;
  /** Every expense, prepaid included. */
  totalSpent: number;
  /** Trip days up to and including today. */
  passedDays: number;
  /** Trip days from today (inclusive) to the end. */
  daysLeft: number;
  /** inTripTotal / passedDays; null before the trip. Expenses dated after today never count. */
  average: number | null;
  /** (budget − totalSpent) / daysLeft; null without budget or after the trip. */
  allowed: number | null;
  status: PaceStatus | null;
};

/** Over-pace tolerance before the status turns red. */
export const PACE_WARN_RATIO = 1.15;

export function paceStatus(average: number | null, allowed: number | null): PaceStatus | null {
  if (average == null || allowed == null) return null;
  if (allowed <= 0) return average > 0 ? "over" : "good";
  if (average <= allowed) return "good";
  // Epsilon keeps exactly +15% (115 vs 100) on the orange side despite float rounding.
  if (average / allowed <= PACE_WARN_RATIO + 1e-9) return "warn";
  return "over";
}

export function computePace(args: {
  expenses: DailyExpenseInput[];
  start: string | null | undefined;
  end: string | null | undefined;
  today: string;
  budget: number;
}): Pace {
  const span = tripSpan(args.start, args.end);
  const t = isoToDayNum(args.today);
  let totalSpent = 0;
  let inTripTotal = 0;
  for (const x of args.expenses) {
    const a = amountOf(x);
    totalSpent += a;
    const n = isoToDayNum(x.expense_date);
    if (t != null && n != null && n <= t && inSpan(x.expense_date, span)) inTripTotal += a;
  }
  if (!span || t == null) {
    return { phase: "unknown", inTripTotal, totalSpent, passedDays: 0, daysLeft: 0, average: null, allowed: null, status: null };
  }
  const phase: PacePhase = t < span.s ? "before" : t > span.e ? "after" : "during";
  const passedDays = phase === "before" ? 0 : phase === "after" ? span.length : t - span.s + 1;
  const daysLeft = phase === "before" ? span.length : phase === "after" ? 0 : span.e - t + 1;
  const average = passedDays > 0 ? inTripTotal / passedDays : null;
  const allowed = args.budget > 0 && daysLeft > 0 ? (args.budget - totalSpent) / daysLeft : null;
  return { phase, inTripTotal, totalSpent, passedDays, daysLeft, average, allowed, status: paceStatus(average, allowed) };
}

// ---------------------------------------------------------------- prepaid

export type PrepaidGroup = "beforeTrip" | "upcoming" | "afterTrip";

/**
 * Everything the average leaves out: expenses dated before the trip, after
 * today (e.g. hotels booked for later days), or after the trip ended. Each
 * group is sorted by date. Without trip dates nothing is prepaid.
 */
export function prepaidExpenses<T extends DailyExpenseInput>(
  expenses: T[],
  start: string | null | undefined,
  end: string | null | undefined,
  today: string,
): { items: T[]; total: number; groups: Record<PrepaidGroup, T[]> } {
  const span = tripSpan(start, end);
  const t = isoToDayNum(today);
  const groups: Record<PrepaidGroup, T[]> = { beforeTrip: [], upcoming: [], afterTrip: [] };
  if (!span || t == null) return { items: [], total: 0, groups };
  for (const x of expenses) {
    const n = isoToDayNum(x.expense_date);
    if (n == null || n < span.s) groups.beforeTrip.push(x);
    else if (n > t) groups.upcoming.push(x);
    else if (n > span.e) groups.afterTrip.push(x);
  }
  const byDate = (a: T, b: T) => (a.expense_date < b.expense_date ? -1 : a.expense_date > b.expense_date ? 1 : 0);
  for (const g of Object.values(groups)) g.sort(byDate);
  const items = [...groups.beforeTrip, ...groups.upcoming, ...groups.afterTrip];
  return { items, total: items.reduce((s, x) => s + amountOf(x), 0), groups };
}

// ---------------------------------------------------------------- day rows

export type DayRow<T extends DailyExpenseInput = DailyExpenseInput> = {
  date: string;
  /** 1-based day of the trip. */
  dayNumber: number;
  /** Raw itinerary label, e.g. "Tokyo — Meiji Jingu, Harajuku". */
  cityLabel: string | null;
  /** City the day is counted under (see extractCity). */
  city: string | null;
  isToday: boolean;
  total: number;
  byCategory: Record<string, number>;
  items: T[];
};

export type TripDay<T extends DailyExpenseInput = DailyExpenseInput> = DayRow<T> & {
  isFuture: boolean;
  /** The itinerary has a flight that day. */
  isFlight: boolean;
};

/** Words that mark a travel day rather than a place. */
const FLIGHT_WORDS = /טיסה|טסים|✈|flight|airport|נמל התעופה|נתב"?ג/i;

/**
 * Whether a day counts under a city. Not when the "city" is just the
 * destination country (e.g. "יפן" on the flight day), when the label talks
 * about a flight, or when it is a flight day with nothing spent.
 */
export function isRealCityDay(args: {
  label: string | null;
  city: string | null;
  country?: string | null;
  isFlight?: boolean;
  total?: number;
}): boolean {
  if (!args.city) return false;
  const norm = (x: string) => x.trim().toLowerCase();
  if (args.country && norm(args.city) === norm(args.country)) return false;
  if (args.label && FLIGHT_WORDS.test(args.label)) return false;
  if (args.isFlight && !((args.total ?? 0) > 0)) return false;
  return true;
}

/**
 * Every trip day from start to end, in date order, with that day's expenses.
 * `city` is null for days that are not a real city day (see isRealCityDay).
 */
export function buildTripDays<T extends DailyExpenseInput>(args: {
  expenses: T[];
  start: string | null | undefined;
  end: string | null | undefined;
  today: string;
  cityByDate: Record<string, string | null | undefined>;
  flightDates?: ReadonlySet<string>;
  country?: string | null;
}): TripDay<T>[] {
  const span = tripSpan(args.start, args.end);
  const t = isoToDayNum(args.today);
  if (!span) return [];
  const byDate = new Map<string, T[]>();
  for (const x of args.expenses) {
    const key = isoToDayNum(x.expense_date);
    if (key == null || key < span.s || key > span.e) continue;
    const iso = dayNumToIso(key);
    const list = byDate.get(iso);
    if (list) list.push(x);
    else byDate.set(iso, [x]);
  }
  const days: TripDay<T>[] = [];
  for (let n = span.s; n <= span.e; n++) {
    const date = dayNumToIso(n);
    const items = byDate.get(date) ?? [];
    const byCategory: Record<string, number> = {};
    let total = 0;
    for (const x of items) {
      const a = amountOf(x);
      total += a;
      byCategory[x.category] = (byCategory[x.category] ?? 0) + a;
    }
    const label = args.cityByDate[date]?.trim() || null;
    const isFlight = args.flightDates?.has(date) ?? false;
    const city = extractCity(label);
    days.push({
      date,
      dayNumber: n - span.s + 1,
      cityLabel: label,
      city: isRealCityDay({ label, city, country: args.country, isFlight, total }) ? city : null,
      isToday: n === t,
      isFuture: t == null || n > t,
      isFlight,
      total,
      byCategory,
      items,
    });
  }
  return days;
}

/**
 * One row per trip day from the start until today (or the last day after the
 * trip), newest first. Future days are omitted; empty days are kept.
 */
export function buildDayRows<T extends DailyExpenseInput>(args: Parameters<typeof buildTripDays<T>>[0]): DayRow<T>[] {
  return buildTripDays(args)
    .filter((d) => !d.isFuture)
    .reverse()
    .map(({ isFuture: _f, isFlight: _fl, ...row }) => row);
}

export type CityStat = { city: string; days: number; total: number; average: number };

/** Per-city totals over the given rows, in trip order (first visit first). Days without a city are skipped. */
export function cityBreakdown(rows: DayRow[]): CityStat[] {
  const map = new Map<string, { days: number; total: number; firstDay: number }>();
  for (const r of rows) {
    if (!r.city) continue;
    const s = map.get(r.city) ?? { days: 0, total: 0, firstDay: r.dayNumber };
    s.days += 1;
    s.total += r.total;
    s.firstDay = Math.min(s.firstDay, r.dayNumber);
    map.set(r.city, s);
  }
  return [...map.entries()]
    .sort((a, b) => a[1].firstDay - b[1].firstDay)
    .map(([city, s]) => ({ city, days: s.days, total: s.total, average: s.days > 0 ? s.total / s.days : 0 }));
}

/** Category keys with a non-zero amount, known order first, then extras. */
export function categoriesPresent(amounts: Record<string, number>[], knownOrder: string[]): string[] {
  const seen = new Set<string>();
  for (const m of amounts) for (const [k, v] of Object.entries(m)) if (v !== 0) seen.add(k);
  return [...knownOrder.filter((k) => seen.has(k)), ...[...seen].filter((k) => !knownOrder.includes(k)).sort()];
}

/** Largest day total in the rows — the 100% width of the bars. */
export function maxDayTotal(rows: DayRow[]): number {
  return rows.reduce((m, r) => Math.max(m, r.total), 0);
}

export type CategoryStat = { category: string; total: number; count: number };

/** Totals per category, largest first (ties: known order). Zero totals are dropped. */
export function categoryTotals(expenses: DailyExpenseInput[], knownOrder: string[]): CategoryStat[] {
  const map = new Map<string, CategoryStat>();
  for (const x of expenses) {
    const s = map.get(x.category) ?? { category: x.category, total: 0, count: 0 };
    s.total += amountOf(x);
    s.count += 1;
    map.set(x.category, s);
  }
  const rank = (k: string) => {
    const i = knownOrder.indexOf(k);
    return i < 0 ? knownOrder.length : i;
  };
  return [...map.values()]
    .filter((s) => s.total !== 0)
    .sort((a, b) => b.total - a.total || rank(a.category) - rank(b.category) || a.category.localeCompare(b.category));
}

/** Category amounts of a group of expenses, for a breakdown bar. */
export function categoryAmounts(expenses: DailyExpenseInput[]): Record<string, number> {
  const m: Record<string, number> = {};
  for (const x of expenses) m[x.category] = (m[x.category] ?? 0) + amountOf(x);
  return m;
}

/** "over" when an amount is above the allowed daily spend; null when there is no allowance. */
export function amountTone(amount: number, allowed: number | null): "ok" | "over" | null {
  if (allowed == null) return null;
  return amount > allowed ? "over" : "ok";
}

/** Bar width in percent of `max`; 0 for empty, at least 2% for any positive amount. */
export function barPercent(amount: number, max: number): number {
  if (!(amount > 0) || !(max > 0)) return 0;
  return Math.max(2, Math.min(100, (amount / max) * 100));
}

// ---------------------------------------------------------------- outlook

export type Outlook = {
  /** Spent today (expenses dated today). */
  todaySpent: number;
  /**
   * Today's allowance, fixed for the whole day:
   * (budget − everything spent except today) ÷ days left including today.
   * Null without a budget or outside the trip.
   */
  allowedPerDay: number | null;
  /** allowedPerDay − todaySpent; negative = over by that much. */
  remainingToday: number | null;
  /**
   * Expected trip total. totalSpent (prepaid and future-dated lodging included)
   * plus, for today and each later day: the non-lodging daily average (today:
   * only what is left of it), and the lodging daily average only for days that
   * have no lodging expense recorded yet. Null before the trip.
   */
  projected: number | null;
  /** The #30 formula (one average incl. lodging for every remaining day), kept for comparison. */
  projectedNaive: number | null;
  /** Daily spend from today on that lands exactly on the budget (gap = 0). */
  requiredPerDay: number | null;
  /** good: gap ≤ 0 · warn: gap ≤ 5% of budget · over: more. Null without budget/projection. */
  status: "good" | "warn" | "over" | null;
  /** projected − budget. */
  gap: number | null;
  /** gap ÷ days left including today, only when over. */
  savePerDay: number | null;
  /** totalSpent ÷ budget. */
  spentPct: number | null;
  /** Days passed including today ÷ trip days. */
  timePct: number | null;
  tripDays: number;
};

/** The expense category that holds lodging. */
export const LODGING_CATEGORY = "accommodation";
/** "A bit over" goes up to this share of the budget. */
export const STATUS_WARN_SHARE = 0.05;

export function computeOutlook(args: {
  expenses: DailyExpenseInput[];
  start: string | null | undefined;
  end: string | null | undefined;
  today: string;
  budget: number;
}): Outlook & { pace: Pace } {
  const pace = computePace(args);
  const span = tripSpan(args.start, args.end);
  const t = isoToDayNum(args.today);
  const tripDays = span?.length ?? 0;
  const during = pace.phase === "during";
  let todaySpent = 0;
  if (during) for (const x of args.expenses) if (isoToDayNum(x.expense_date) === t) todaySpent += amountOf(x);
  const hasBudget = args.budget > 0;
  const allowedPerDay = hasBudget && during && pace.daysLeft > 0 ? (args.budget - (pace.totalSpent - todaySpent)) / pace.daysLeft : null;
  const remainingToday = allowedPerDay != null ? allowedPerDay - todaySpent : null;
  let projected: number | null = null;
  let projectedNaive: number | null = null;
  if (pace.phase === "after") projected = projectedNaive = pace.totalSpent;
  else if (during && pace.average != null && span && t != null) {
    const daysAfter = Math.max(0, pace.daysLeft - 1);
    projectedNaive = pace.totalSpent + Math.max(0, pace.average - todaySpent) + pace.average * daysAfter;
    // Split the average so lodging already booked for coming nights is not counted twice.
    let pastLodging = 0;
    let todayOther = 0;
    const lodgedDays = new Set<number>();
    for (const x of args.expenses) {
      const n = isoToDayNum(x.expense_date);
      if (n == null || n < span.s || n > span.e) continue;
      const lodging = x.category === LODGING_CATEGORY;
      if (lodging && n >= t) lodgedDays.add(n);
      if (n > t) continue;
      if (lodging) pastLodging += amountOf(x);
      else if (n === t) todayOther += amountOf(x);
    }
    const lodgingAvg = pastLodging / pace.passedDays;
    const otherAvg = pace.average - lodgingAvg;
    const unlodged = pace.daysLeft - lodgedDays.size;
    projected = pace.totalSpent + Math.max(0, otherAvg - todayOther) + otherAvg * daysAfter + lodgingAvg * Math.max(0, unlodged);
  }
  const gap = hasBudget && projected != null ? projected - args.budget : null;
  const savePerDay = gap != null && gap > 0 && during && pace.daysLeft > 0 ? gap / pace.daysLeft : null;
  let requiredPerDay: number | null = null;
  if (hasBudget && during && allowedPerDay != null) {
    // Spending X a day from today: if today is still under X, X = allowedPerDay; otherwise
    // today is fixed and the rest is spread over the days after it.
    const daysAfter = pace.daysLeft - 1;
    requiredPerDay = todaySpent <= allowedPerDay ? allowedPerDay : daysAfter > 0 ? (args.budget - pace.totalSpent) / daysAfter : null;
  }
  const status = gap == null ? null : gap <= 0 ? "good" : gap <= args.budget * STATUS_WARN_SHARE + 1e-9 ? "warn" : "over";
  return {
    pace,
    todaySpent,
    allowedPerDay,
    remainingToday,
    projected,
    projectedNaive,
    requiredPerDay,
    status,
    gap,
    savePerDay,
    spentPct: hasBudget ? pace.totalSpent / args.budget : null,
    timePct: tripDays > 0 && pace.phase !== "unknown" ? pace.passedDays / tripDays : null,
    tripDays,
  };
}

/** Hebrew weekday names, Sunday first. */
export const HEBREW_WEEKDAYS = ["יום ראשון", "יום שני", "יום שלישי", "יום רביעי", "יום חמישי", "יום שישי", "שבת"] as const;

/**
 * Full Hebrew weekday of a "YYYY-MM-DD" string, from civil-day arithmetic only
 * (1970-01-01 was a Thursday), so no time zone can move it. Null when invalid.
 */
export function hebrewWeekday(iso: string): string | null {
  const n = isoToDayNum(iso);
  if (n == null) return null;
  return HEBREW_WEEKDAYS[(((n + 4) % 7) + 7) % 7];
}

export type TargetDiff = { kind: "under" | "over" | "exact"; amount: number };

/** Whole-unit difference of an amount from a daily target (negative target counts as 0). Null without a target. */
export function targetDiff(amount: number, target: number | null): TargetDiff | null {
  if (target == null) return null;
  const d = Math.round(amount) - Math.round(Math.max(0, target));
  return d === 0 ? { kind: "exact", amount: 0 } : d < 0 ? { kind: "under", amount: -d } : { kind: "over", amount: d };
}
