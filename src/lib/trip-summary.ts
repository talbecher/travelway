/**
 * Pure model of the "סיכום הטיול" page and its share image / text. Read-only: it only
 * combines rows already loaded in the browser (trip, itinerary days, day stops, saved
 * recommendations, hotels, expenses). Nothing here writes or fetches.
 *
 * Rules (each one is unit-tested in trip-summary.test.ts):
 * - Phase: before / during / after from the trip dates and today (budget-daily tripSpan).
 *   During the trip everything is counted up to and including today ("סיכום עד עכשיו").
 * - Cities: budget-daily buildTripDays city per day (extractCity + isRealCityDay), and days
 *   with a flight entry are never a city day here. Unique, in order of first appearance.
 * - Visited places: the trip's recommendations with status "visited". Only one whose visited_at
 *   (device-local date) is before the trip start is left out; no visited_at still counts, since
 *   the row belongs to this trip. visited_at only orders (no date = last). One per place: same
 *   provider_place_id, or the same normalized name; the higher rating wins, then the one with a
 *   review, then the earlier visit.
 * - Kilometres (approximate): straight-line distance between consecutive located stops of each
 *   counted day (flight entries skipped), plus the straight-line distances between the centers
 *   of consecutive city stays. A city's center is the mean of its days' stop points.
 *   Outliers: a point more than KM_OUTLIER_KM from the median of all counted points (median
 *   latitude, median longitude) is dropped everywhere (a wrong geocode or a home point), and a
 *   single hop longer than KM_MAX_HOP is not counted (kmSegments lists both for review).
 * - Best: up to 5 visited places with a rating, highest first, then earliest visit.
 * - Money: budget-daily numbers — total (prepaid included), average per day (computePace,
 *   prepaid excluded), most expensive trip day, top 3 categories by share of the total, and
 *   the difference from the budget only when a budget is set. Per city: cityBreakdown average.
 */
import type { LatLng } from "./coords";
import {
  buildTripDays,
  categoryTotals,
  cityBreakdown,
  computePace,
  isoToDayNum,
  tripSpan,
  type DailyExpenseInput,
} from "./budget-daily";
import { haversine } from "./geo";
import { stopPoint, withReadLocations, type ReadLocationStop } from "./home-stop-location";
import type { NightHotel, SavedRecLocation } from "./day-location";
import { mergeTripVisits, rankVisits, type LocalExclusions, type TripVisit, type VisitExpenseRow, type VisitSource, type VisitStopRow } from "./trip-visits";

export type SummaryPhase = "before" | "during" | "after" | "unknown";

export type SummaryTrip = {
  title: string | null;
  destination_country: string | null;
  start_date: string | null;
  end_date: string | null;
  total_budget_ils: number | string | null;
};

/** An expense row: budget fields, plus the place fields "מה עשינו" reads when present. */
export type SummaryExpense = DailyExpenseInput & Partial<Omit<VisitExpenseRow, "expense_date" | "category">>;

/** Expenses with an id, as trip-visits rows. */
function placeExpenses(expenses: readonly SummaryExpense[]): VisitExpenseRow[] {
  return expenses.flatMap((x) => (x.id ? [{ ...x, id: x.id }] : []));
}

export type SummaryDay = { id: string; date: string; day_number: number; city_label: string | null };

export type SummaryRec = SavedRecLocation & {
  status: string;
  rating: number | null;
  review: string | null;
  visited_at: string | null;
  photo_url?: string | null;
  provider_place_id?: string | null;
  type?: string | null;
};

export type VisitedPlace = {
  /** trip-visits item key ("rec:<id>", "stop:<id>", "expense:<id>"). */
  id: string;
  name: string;
  /** The recommendation behind the place, if any. */
  recId: string | null;
  rating: number | null;
  review: string | null;
  /** Trip day of the place (stop / expense day, else the visit date); null when unknown. */
  date: string | null;
  /** Order within the day (stops first, by display order). */
  order: number;
  /** City of that trip day, else the recommendation's own city. */
  city: string | null;
  point: LatLng | null;
  sources: VisitSource[];
  /** Recommendation type, else the first stop's entry type (e.g. "food"); null when unknown. */
  type: string | null;
};

export type CitySummary = {
  name: string;
  /** Counted (non-flight) days in this city. */
  days: number;
  visitedCount: number;
  /** Up to 3 visited place names: highest rating first, then earliest visit. */
  topNames: string[];
  /** budget-daily cityBreakdown average per day; null when nothing was spent there. */
  avgPerDay: number | null;
  center: LatLng | null;
};

export type CategoryShare = { category: string; total: number; pct: number };

export type MoneySummary = {
  /** Every expense, prepaid included (the budget page's "הוצאנו"). */
  total: number;
  /** Expenses inside the trip up to today ÷ counted days; null before the trip. */
  avgPerDay: number | null;
  priciestDay: { date: string; city: string | null; total: number } | null;
  topCategories: CategoryShare[];
  /** Null when no budget is set. */
  budget: number | null;
  /** budget − total: "under" = left over, "over" = overspent. Null without a budget. */
  budgetDiff: { kind: "under" | "over" | "exact"; amount: number } | null;
};

export type TripSummary = {
  phase: SummaryPhase;
  title: string;
  destination: string | null;
  start: string | null;
  end: string | null;
  /** Length of the whole trip from its dates. */
  tripDays: number;
  /** Days counted so far (= tripDays after the trip). */
  daysCounted: number;
  cities: CitySummary[];
  /** City stays in order (a city visited twice appears twice), with their centers. */
  route: Array<{ city: string; center: LatLng | null }>;
  visited: VisitedPlace[];
  km: number;
  best: VisitedPlace[];
  money: MoneySummary;
  /** The merged places behind `visited` (for "סגירת טיול"). */
  visits: TripVisit[];
  /** Counted days with their id and budget city (null on flight / unknown days); `flight`: a flight entry that day. */
  countedDays: Array<{ id: string; date: string; city: string | null; flight: boolean }>;
};

// ---------------------------------------------------------------- helpers

/** Device-local calendar date of a timestamp (a bare date is returned as is). */
export function localDateOf(ts: string | null | undefined): string | null {
  if (!ts) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(ts)) return ts;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const normName = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

const distKm = (a: LatLng, b: LatLng) => haversine({ lat: a.lat, lon: a.lng }, { lat: b.lat, lon: b.lng });

/** A point farther than this from the trip's median point is left out (outside the destination). */
export const KM_OUTLIER_KM = 1500;
/** A single hop longer than this is not counted. */
export const KM_MAX_HOP = 800;

/** Distance along points in order, km; hops longer than `maxHop` are skipped. */
export function pathKm(points: readonly LatLng[], maxHop = Infinity): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const d = distKm(points[i - 1], points[i]);
    if (d <= maxHop) total += d;
  }
  return total;
}

const median = (xs: number[]): number => {
  const v = xs.slice().sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

/** Median latitude and median longitude of the points; null without points. */
export function medianPoint(points: readonly LatLng[]): LatLng | null {
  if (points.length === 0) return null;
  return { lat: median(points.map((p) => p.lat)), lng: median(points.map((p) => p.lng)) };
}

/** A located stop with the label used in the km report. */
export type NamedPoint = LatLng & { label?: string };

export type KmSegment = {
  kind: "day" | "city";
  /** Day date for "day" segments. */
  date: string | null;
  from: string;
  to: string;
  km: number;
  /** false: longer than KM_MAX_HOP, not added. */
  counted: boolean;
};

/**
 * Kilometre breakdown. Points far from the median are dropped first (`dropped`); city centers are
 * the mean of each city's kept points; hops longer than KM_MAX_HOP stay listed but uncounted.
 */
export function kmSegments(
  days: ReadonlyArray<{ date: string; city: string | null; points: readonly NamedPoint[] }>,
): {
  km: number;
  segments: KmSegment[];
  dropped: Array<NamedPoint & { date: string; kmFromMedian: number }>;
  centers: Map<string, LatLng | null>;
  stays: string[];
} {
  const mid = medianPoint(days.flatMap((d) => d.points));
  const dropped: Array<NamedPoint & { date: string; kmFromMedian: number }> = [];
  const kept = days.map((d) => ({
    ...d,
    points: d.points.filter((p) => {
      const off = mid ? distKm(mid, p) : 0;
      if (off <= KM_OUTLIER_KM) return true;
      dropped.push({ ...p, date: d.date, kmFromMedian: off });
      return false;
    }),
  }));
  const segments: KmSegment[] = [];
  const label = (p: NamedPoint, i: number) => p.label?.trim() || `נקודה ${i + 1}`;
  for (const d of kept) {
    for (let i = 1; i < d.points.length; i++) {
      const km = distKm(d.points[i - 1], d.points[i]);
      segments.push({ kind: "day", date: d.date, from: label(d.points[i - 1], i - 1), to: label(d.points[i], i), km, counted: km <= KM_MAX_HOP });
    }
  }
  const stays: string[] = [];
  const cityPoints = new Map<string, LatLng[]>();
  for (const d of kept) {
    if (!d.city) continue;
    if (stays[stays.length - 1] !== d.city) stays.push(d.city);
    const pts = cityPoints.get(d.city) ?? [];
    pts.push(...d.points);
    cityPoints.set(d.city, pts);
  }
  const centers = new Map<string, LatLng | null>();
  for (const [c, pts] of cityPoints) centers.set(c, mean(pts));
  const located = stays.map((c) => ({ c, p: centers.get(c) ?? null })).filter((x): x is { c: string; p: LatLng } => !!x.p);
  for (let i = 1; i < located.length; i++) {
    const km = distKm(located[i - 1].p, located[i].p);
    segments.push({ kind: "city", date: null, from: located[i - 1].c, to: located[i].c, km, counted: km <= KM_MAX_HOP });
  }
  const km = segments.reduce((sum, x) => sum + (x.counted ? x.km : 0), 0);
  return { km, segments, dropped, centers, stays };
}

function mean(points: readonly LatLng[]): LatLng | null {
  if (points.length === 0) return null;
  const s = points.reduce((a, p) => ({ lat: a.lat + p.lat, lng: a.lng + p.lng }), { lat: 0, lng: 0 });
  return { lat: s.lat / points.length, lng: s.lng / points.length };
}

/** "~1,230": whole km under 100, else rounded to 10. Show it LTR-isolated in RTL text. */
export function kmNumber(km: number): string {
  const v = km < 100 ? Math.round(km) : Math.round(km / 10) * 10;
  return `~${v.toLocaleString("en-US")}`;
}

/** "~1,230 ק״מ" */
export function formatKm(km: number): string {
  return `${kmNumber(km)} ק״מ`;
}

/** Left-to-right isolate, so "~1,230" keeps its "~" on the left inside Hebrew text. */
const ltr = (s: string) => `\u2066${s}\u2069`;

/** "05.11 – 26.11.2026" (one year shown when both dates share it). */
export function formatTripDates(start: string | null, end: string | null): string {
  const p = (iso: string | null) => /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
  const a = p(start), b = p(end);
  if (!a || !b) return "";
  if (a[1] === b[1]) return `${a[3]}.${a[2]} – ${b[3]}.${b[2]}.${b[1]}`;
  return `${a[3]}.${a[2]}.${a[1]} – ${b[3]}.${b[2]}.${b[1]}`;
}

export const dayCountLabel = (n: number) => (n === 1 ? "יום אחד" : `${n} ימים`);

// ---------------------------------------------------------------- stop points

/** Stop row fields read for the per-day points (the home summary select has them all). */
export type SummaryStop = ReadLocationStop & { day_id: string };

/**
 * Located points of each day's stops, in display order, through the shared read-time resolver
 * (withReadLocations + stopPoint: own point, linked rec, linked / night hotel, a named saved rec).
 * Flight entries are skipped. Days without points are absent.
 */
export function dayStopPoints<H extends NightHotel>(
  days: readonly SummaryDay[],
  entriesByDay: Record<string, readonly SummaryStop[]>,
  recs: readonly SavedRecLocation[],
  hotels: readonly H[],
): Record<string, NamedPoint[]> {
  const out: Record<string, NamedPoint[]> = {};
  for (const d of days) {
    const entries = (entriesByDay[d.id] ?? []).filter((e) => e.entry_type !== "flight");
    if (entries.length === 0) continue;
    const pts = withReadLocations(entries, { recs, hotels, date: d.date }).flatMap((e): NamedPoint[] => {
      const p = stopPoint(e);
      return p ? [{ ...p, label: e.title }] : [];
    });
    if (pts.length > 0) out[d.id] = pts;
  }
  return out;
}

/** Dates of itinerary days that have a flight entry. */
export function flightDatesOf(days: readonly SummaryDay[], entriesByDay: Record<string, readonly { entry_type: string }[]>): Set<string> {
  const s = new Set<string>();
  for (const d of days) if ((entriesByDay[d.id] ?? []).some((e) => e.entry_type === "flight")) s.add(d.date);
  return s;
}

// ---------------------------------------------------------------- visited

/** Visit dates ascending; no date sorts last. */
export function compareVisitDate(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  return a < b ? -1 : 1;
}

/**
 * The trip's visited recommendations, one per place, sorted by visit date (no date last).
 * Left out: a visit dated before `tripStart`. A row without visited_at counts.
 */
export function visitedPlaces(recs: readonly SummaryRec[], tripStart: string): Array<SummaryRec & { date: string | null }> {
  type Row = SummaryRec & { date: string | null };
  // Higher rating, then a written review, then the earlier visit (no date = last).
  const better = (a: Row, b: Row) =>
    (a.rating ?? 0) - (b.rating ?? 0) || (a.review?.trim() ? 1 : 0) - (b.review?.trim() ? 1 : 0) || -compareVisitDate(a.date, b.date);
  const groups: Array<{ keys: Set<string>; row: Row }> = [];
  for (const r of recs) {
    if (r.status !== "visited") continue;
    const date = localDateOf(r.visited_at);
    const name = normName(r.name);
    if (!name || (date != null && date < tripStart)) continue;
    const keys = [`n:${name}`, ...(r.provider_place_id ? [`p:${r.provider_place_id}`] : [])];
    const row = { ...r, date };
    const g = groups.find((x) => keys.some((k) => x.keys.has(k)));
    if (!g) {
      groups.push({ keys: new Set(keys), row });
      continue;
    }
    for (const k of keys) g.keys.add(k);
    if (better(row, g.row) > 0) g.row = row;
  }
  return groups.map((g) => g.row).sort((a, b) => compareVisitDate(a.date, b.date) || a.name.localeCompare(b.name));
}

/** Highest rating first, then earliest visit (no date = last); only rated places. */
export function bestPlaces<T extends { rating: number | null; date: string | null; name: string }>(places: readonly T[], limit = 5): T[] {
  return places
    .filter((p) => (p.rating ?? 0) > 0)
    .slice()
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || compareVisitDate(a.date, b.date) || a.name.localeCompare(b.name))
    .slice(0, limit);
}

// ---------------------------------------------------------------- summary

export function buildTripSummary(args: {
  trip: SummaryTrip;
  days: readonly SummaryDay[];
  /** dayStopPoints result. */
  pointsByDayId: Record<string, NamedPoint[]>;
  flightDates: ReadonlySet<string>;
  recs: readonly SummaryRec[];
  /** Expenses; rows with an id also feed "מה עשינו" (place expenses). */
  expenses: readonly SummaryExpense[];
  today: string;
  /** Day stops by day id (attraction / food on counted days count as places). */
  stopsByDayId?: Record<string, readonly VisitStopRow[]>;
  /** Stops / expenses marked "לא נספר" on this device. */
  excluded?: LocalExclusions;
}): TripSummary {
  const { trip, today } = args;
  const span = tripSpan(trip.start_date, trip.end_date);
  const t = isoToDayNum(today);
  const phase: SummaryPhase = !span || t == null ? "unknown" : t < span.s ? "before" : t > span.e ? "after" : "during";
  const tripDays = span?.length ?? 0;
  const budget = Number(trip.total_budget_ils ?? 0);
  const expenses = args.expenses as DailyExpenseInput[];
  const base = {
    title: trip.title?.trim() || "הטיול",
    destination: trip.destination_country?.trim() || null,
    start: trip.start_date,
    end: trip.end_date,
    tripDays,
  };

  const cityByDate: Record<string, string | null> = {};
  for (const d of args.days) if (d.date && !(d.date in cityByDate)) cityByDate[d.date] = d.city_label ?? null;
  const tripDayRows = buildTripDays({
    expenses,
    start: trip.start_date,
    end: trip.end_date,
    today,
    cityByDate,
    flightDates: args.flightDates,
    country: trip.destination_country,
  });
  const counted = phase === "after" ? tripDayRows : phase === "during" ? tripDayRows.filter((d) => !d.isFuture) : [];
  const daysCounted = counted.length;

  // Money (budget-daily rules; the per-day average leaves prepaid out).
  const pace = computePace({ expenses, start: trip.start_date, end: trip.end_date, today, budget });
  const cats = categoryTotals(expenses, []);
  const catSum = cats.reduce((s, c) => s + Math.max(0, c.total), 0);
  let priciest: MoneySummary["priciestDay"] = null;
  for (const d of counted) if (d.total > 0 && (!priciest || d.total > priciest.total)) priciest = { date: d.date, city: d.city, total: d.total };
  const diff = budget > 0 ? Math.round(budget) - Math.round(pace.totalSpent) : null;
  const money: MoneySummary = {
    total: pace.totalSpent,
    avgPerDay: phase === "during" || phase === "after" ? pace.average : null,
    priciestDay: priciest,
    topCategories: cats.slice(0, 3).map((c) => ({ category: c.category, total: c.total, pct: catSum > 0 ? Math.round((c.total / catSum) * 100) : 0 })),
    budget: budget > 0 ? budget : null,
    budgetDiff: diff == null ? null : diff === 0 ? { kind: "exact", amount: 0 } : diff > 0 ? { kind: "under", amount: diff } : { kind: "over", amount: -diff },
  };

  if (phase === "before" || phase === "unknown" || !span) {
    return { phase, ...base, daysCounted: 0, cities: [], route: [], visited: [], km: 0, best: [], money, visits: [], countedDays: [] };
  }

  // Cities: budget city per day, never a flight day.
  const dayIdByDate = new Map<string, string>();
  for (const d of args.days) if (!dayIdByDate.has(d.date)) dayIdByDate.set(d.date, d.id);
  const pointsOfDate = (date: string): NamedPoint[] => {
    const id = dayIdByDate.get(date);
    return id ? args.pointsByDayId[id] ?? [] : [];
  };
  const cityOfDate = new Map<string, string>();
  const cityDays = new Map<string, number>();
  for (const d of counted) {
    if (!d.city || d.isFlight) continue;
    cityOfDate.set(d.date, d.city);
    cityDays.set(d.city, (cityDays.get(d.city) ?? 0) + 1);
  }

  // Kilometres (and city centers) without far-off points; see kmSegments.
  const kmInfo = kmSegments(counted.map((d) => ({ date: d.date, city: cityOfDate.get(d.date) ?? null, points: pointsOfDate(d.date) })));
  const { km, centers } = kmInfo;
  const route = kmInfo.stays.map((city) => ({ city, center: centers.get(city) ?? null }));

  // "מה עשינו": visited recommendations + stops + expenses that name a place (trip-visits).
  const knownCity = new Map([...cityDays.keys()].map((c) => [normName(c), c] as const));
  const countedDays = counted.flatMap((d) => {
    const id = dayIdByDate.get(d.date);
    return id ? [{ id, date: d.date, city: cityOfDate.get(d.date) ?? null, flight: d.isFlight }] : [];
  });
  const visits = mergeTripVisits({
    recs: args.recs,
    days: countedDays,
    stopsByDayId: args.stopsByDayId ?? {},
    expenses: placeExpenses(args.expenses),
    tripStart: trip.start_date!,
    excluded: args.excluded,
  });
  const visited: VisitedPlace[] = visits.map((v) => ({
    id: v.key,
    name: v.name,
    recId: v.rec?.id ?? null,
    rating: v.rating,
    review: v.review,
    date: v.date,
    order: v.order,
    city: (v.date ? cityOfDate.get(v.date) : undefined) ?? knownCity.get(normName(v.rec?.city)) ?? (v.rec?.city?.trim() || null),
    point: v.point,
    sources: v.sources,
    type: v.rec?.type ?? v.stops[0]?.entry_type ?? null,
  }));

  const byBudgetCity = new Map(cityBreakdown(counted).map((c) => [c.city, c] as const));
  const cities: CitySummary[] = [...cityDays.keys()].map((name) => {
    const here = visited.filter((v) => v.city === name);
    const spend = byBudgetCity.get(name);
    return {
      name,
      days: cityDays.get(name) ?? 0,
      visitedCount: here.length,
      topNames: rankVisits(here).slice(0, 3).map((v) => v.name),
      avgPerDay: spend && spend.total > 0 ? spend.average : null,
      center: centers.get(name) ?? null,
    };
  });

  // Best: rated places only, highest first, then the earlier day.
  const best = bestPlaces(visited, 5);

  return {
    phase, ...base, daysCounted, cities, route, visited, km, best, money, visits,
    countedDays,
  };
}

// ---------------------------------------------------------------- share text

/** A few lines for WhatsApp. `money` formats an amount in the base currency. */
export function summaryShareText(s: TripSummary, money: (n: number) => string, categoryLabel: (c: string) => string = (c) => c): string {
  const lines: string[] = [];
  lines.push(`✈️ ${s.title}${s.destination ? ` · ${s.destination}` : ""}`);
  const dates = formatTripDates(s.start, s.end);
  lines.push(`📅 ${dates ? `${dates} · ` : ""}${dayCountLabel(s.phase === "during" ? s.daysCounted : s.tripDays)}${s.phase === "during" ? " עד עכשיו" : ""}`);
  if (s.cities.length > 0) lines.push(`🏙️ ${s.route.map((r) => r.city).join(" ← ")}`);
  lines.push(`📍 ${s.visited.length} מקומות שביקרנו · ${ltr(kmNumber(s.km))} ק״מ`);
  if (s.best.length > 0) {
    lines.push(`⭐ הכי טובים: ${s.best.slice(0, 3).map((b) => `${b.name} (${b.rating}★)`).join(", ")}`);
  }
  if (s.money.total > 0) {
    const avg = s.money.avgPerDay != null ? ` · ${money(Math.round(s.money.avgPerDay))} ליום` : "";
    lines.push(`💰 ${money(Math.round(s.money.total))}${avg}`);
    if (s.money.topCategories.length > 0) {
      lines.push(`   ${s.money.topCategories.map((c) => `${categoryLabel(c.category)} ${c.pct}%`).join(" · ")}`);
    }
  }
  lines.push("— TravelWay");
  return lines.join("\n");
}

/** "סיימתם עם ₪X עודף" / "חריגה של ₪X"; during the trip "נשארו ₪X מהתקציב". Null without a budget. */
export function budgetDiffLabel(m: MoneySummary, phase: SummaryPhase, money: (n: number) => string): string | null {
  const d = m.budgetDiff;
  if (!d) return null;
  if (d.kind === "over") return `חריגה של ${money(d.amount)}`;
  if (d.kind === "exact") return "בדיוק בתקציב";
  return phase === "after" ? `סיימתם עם ${money(d.amount)} עודף` : `נשארו ${money(d.amount)} מהתקציב`;
}
