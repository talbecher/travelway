/**
 * "מה עשינו": the places of a trip, merged from three sources so the summary does not depend on
 * tapping "היינו כאן". Pure and read-only.
 *
 * Sources, in this order:
 *  a. Recommendations with status "visited" (not dated before the trip start; trip-summary rule).
 *  b. Day stops of type attraction / food on counted days (past days, today included), unless
 *     their recommendation is skipped or the stop was marked "לא נספר" on this device.
 *  c. Expenses on counted days that name a place (location_name or linked_recommendation_id),
 *     except lodging and transport, unless their recommendation is skipped or marked "לא נספר".
 *
 * One item per place:
 *  - A stop / expense belongs to its linked recommendation; without a link, to the single saved
 *    recommendation it names (visitMatchRec: the #36 name rule, within 300 m for located stops),
 *    else to a saved recommendation with exactly its name in the same city / within 5 km
 *    (sameNameRec).
 *  - Recommendations fold by provider_place_id or normalized name (duplicate rows of one place).
 *  - A stop without a recommendation folds into an earlier item with the same normalized name;
 *    an expense without one folds into an item of the same day that it names
 *    (stopNamesLinkedRec), else into an item with the same normalized name.
 */
import type { LatLng } from "./coords";
import { resolveDayLocation, type SavedRecLocation } from "./day-location";
import { haversine } from "./geo";
import { stopNamesLinkedRec } from "./stop-rec-link";
import { visitMatchRec, type VisitStop } from "./stop-visit";

export type VisitRec = SavedRecLocation & {
  status: string;
  rating: number | null;
  review: string | null;
  visited_at: string | null;
  provider_place_id?: string | null;
  type?: string | null;
};

export type VisitStopRow = {
  id: string;
  day_id: string;
  entry_type: string;
  title: string;
  location_name?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  google_maps_url?: string | null;
  linked_recommendation_id?: string | null;
  linked_hotel_id?: string | null;
  display_order?: number | null;
  photo_url?: string | null;
};

export type VisitExpenseRow = {
  id: string;
  expense_date: string;
  category: string;
  location_name?: string | null;
  description?: string | null;
  linked_recommendation_id?: string | null;
};

/** Stops and expenses marked "לא נספר" on this device. */
export type LocalExclusions = { stops: ReadonlySet<string>; expenses: ReadonlySet<string> };
export const NO_EXCLUSIONS: LocalExclusions = { stops: new Set(), expenses: new Set() };

export type VisitSource = "rec" | "stop" | "expense";

export type TripVisit = {
  /** "rec:<id>" when a recommendation backs it, else "stop:<id>" / "expense:<id>". */
  key: string;
  name: string;
  rec: VisitRec | null;
  /** The recommendation is visited (a stop / expense alone is not). */
  visited: boolean;
  rating: number | null;
  review: string | null;
  /** First trip day it appears on (stop / expense), else the recommendation's visit date. */
  date: string | null;
  /** Stop display order on that day; expenses after stops; recommendation-only last. */
  order: number;
  point: LatLng | null;
  sources: VisitSource[];
  stops: VisitStopRow[];
  expenses: VisitExpenseRow[];
};

/** Stop types counted as a place. */
export const VISIT_STOP_TYPES = new Set(["attraction", "food"]);
/** Expense categories that never count as a place (a hotel bill or a train ticket). */
export const NON_PLACE_EXPENSE_CATEGORIES = new Set(["accommodation", "transport"]);

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** Device-local calendar date of a timestamp (a bare date is returned as is). */
function localDate(ts: string | null | undefined): string | null {
  if (!ts) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(ts)) return ts;
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function stopPlaceName(stop: { title?: string | null; location_name?: string | null }): string {
  return stop.title?.trim() || (stop.location_name ?? "").split(",")[0].trim();
}

export function expensePlaceName(x: VisitExpenseRow): string {
  return (x.location_name ?? "").split(",")[0].trim();
}

/** The expense as a stop, for the stop-to-recommendation name match. */
export function expenseAsStop(x: VisitExpenseRow): VisitStop {
  return {
    entry_type: x.category === "food" ? "food" : "attraction",
    title: expensePlaceName(x),
    location_name: x.location_name ?? null,
    latitude: null,
    longitude: null,
    google_maps_url: null,
    linked_recommendation_id: x.linked_recommendation_id ?? null,
  };
}

/** Max distance for a same-name match when both the place and the saved recommendation have a point. */
export const SAME_NAME_MAX_KM = 5;

/** Where a stop / expense is: the day's city (extractCity of its label), the parts of its place
 * name after the first comma ("Ichiran, Kyoto"), and its own point. */
export type PlaceWhere = { cities: ReadonlyArray<string | null | undefined>; point: LatLng | null };

/**
 * A saved recommendation with exactly the place's name (normalized), when the #36 match found
 * none (e.g. a located stop farther than 300 m from the saved point). Only when they are in the
 * same place: the recommendation's city is one of the place's cities, or both have a point within
 * SAME_NAME_MAX_KM. Without either, no match (a chain like "Ichiran" exists in many cities).
 * Rows with one name are one place (as in the merge), so the best of them is used.
 */
export function sameNameRec<R extends VisitRec>(name: string, recs: readonly R[], where: PlaceWhere): R | null {
  const n = norm(name);
  if (!n) return null;
  const cities = new Set(where.cities.map((c) => norm(c)).filter(Boolean));
  const near = (r: R) => {
    if (r.city && cities.has(norm(r.city))) return true;
    const p = resolveDayLocation(r);
    return !!p && !!where.point && haversine({ lat: p.lat, lon: p.lng }, { lat: where.point.lat, lon: where.point.lng }) <= SAME_NAME_MAX_KM;
  };
  let best: R | null = null;
  for (const r of recs) if (norm(r.name) === n && near(r) && (!best || betterRec(r, best))) best = r;
  return best;
}

/** City words in a place name after its first comma ("Nishiki Market, Kyoto" → ["Kyoto"]). */
function placeCities(locationName: string | null | undefined): string[] {
  return (locationName ?? "").split(",").slice(1).map((p) => p.trim()).filter(Boolean);
}

const recKeys = (r: VisitRec) => [`r:${r.id}`, `n:${norm(r.name)}`, ...(r.provider_place_id ? [`p:${r.provider_place_id}`] : [])];

/** Higher rating, then a written review, then visited, then the earlier visit. */
function betterRec(a: VisitRec, b: VisitRec): boolean {
  const score = (r: VisitRec) => [(r.rating ?? 0), r.review?.trim() ? 1 : 0, r.status === "visited" ? 1 : 0];
  const [x, y] = [score(a), score(b)];
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] > y[i];
  const da = localDate(a.visited_at), db = localDate(b.visited_at);
  if (da && db) return da < db;
  return !!da && !db;
}

export function mergeTripVisits(args: {
  recs: readonly VisitRec[];
  /** Counted trip days (past days, today included), in date order, with the day's city
   * (extractCity of its label; null on flight / unknown days). */
  days: ReadonlyArray<{ id: string; date: string; city?: string | null }>;
  stopsByDayId: Record<string, readonly VisitStopRow[]>;
  expenses: readonly VisitExpenseRow[];
  tripStart: string;
  excluded?: LocalExclusions;
}): TripVisit[] {
  const excluded = args.excluded ?? NO_EXCLUSIONS;
  const recById = new Map(args.recs.map((r) => [r.id, r] as const));
  const items: TripVisit[] = [];
  const byKey = new Map<string, TripVisit>();
  const register = (item: TripVisit, keys: string[]) => {
    for (const k of keys) if (!byKey.has(k)) byKey.set(k, item);
  };
  const setRec = (item: TripVisit, rec: VisitRec) => {
    if (!item.rec || betterRec(rec, item.rec)) {
      item.rec = rec;
      item.visited = item.visited || rec.status === "visited";
      item.rating = rec.rating ?? item.rating;
      item.review = rec.review?.trim() || item.review;
      item.point = resolveDayLocation(rec) ?? item.point;
      if (!item.key.startsWith("rec:")) item.key = `rec:${rec.id}`;
      item.name = rec.name;
    } else if (rec.status === "visited") item.visited = true;
    if (!item.sources.includes("rec") && rec.status === "visited") item.sources.push("rec");
    register(item, recKeys(rec));
  };
  const newItem = (key: string, name: string, date: string | null, order: number): TripVisit => {
    const item: TripVisit = { key, name, rec: null, visited: false, rating: null, review: null, date, order, point: null, sources: [], stops: [], expenses: [] };
    items.push(item);
    return item;
  };
  const findRecItem = (rec: VisitRec) => recKeys(rec).map((k) => byKey.get(k)).find(Boolean) ?? null;
  const placeDate = (item: TripVisit, date: string, order: number) => {
    // Day sources set the item's day (first one wins); a rec-only date gives way.
    if (!item.stops.length && !item.expenses.length) {
      item.date = date;
      item.order = order;
    }
  };

  // a. Visited recommendations.
  for (const r of args.recs) {
    if (r.status !== "visited" || !norm(r.name)) continue;
    const date = localDate(r.visited_at);
    if (date != null && date < args.tripStart) continue;
    const existing = findRecItem(r);
    if (existing) {
      setRec(existing, r);
      continue;
    }
    const item = newItem(`rec:${r.id}`, r.name, date, 20000);
    setRec(item, r);
  }

  const recFor = (linkedId: string | null | undefined, asStop: VisitStop, dayCity: string | null | undefined): VisitRec | null => {
    if (linkedId) return recById.get(linkedId) ?? null;
    return (
      visitMatchRec(asStop, args.recs) ??
      sameNameRec(stopPlaceName(asStop), args.recs, { cities: [dayCity, ...placeCities(asStop.location_name)], point: resolveDayLocation(asStop) })
    );
  };
  /** A place without a recommendation folds by name only into another one without (never into a
   * saved recommendation's item: that needs recFor's rules, e.g. not another city's "Ichiran"). */
  const byNameNoRec = (name: string) => {
    const it = byKey.get(`n:${norm(name)}`);
    return it && !it.rec ? it : null;
  };

  // b. Stops of counted days.
  const dayDates = new Set(args.days.map((d) => d.date));
  const cityOfDate = new Map(args.days.map((d) => [d.date, d.city ?? null] as const));
  for (const day of args.days) {
    for (const stop of args.stopsByDayId[day.id] ?? []) {
      if (!VISIT_STOP_TYPES.has(stop.entry_type) || excluded.stops.has(stop.id)) continue;
      const rec = recFor(stop.linked_recommendation_id, stop as VisitStop, day.city);
      if (rec?.status === "skipped") continue;
      const order = stop.display_order ?? 0;
      let item: TripVisit | null = rec ? findRecItem(rec) : byNameNoRec(stopPlaceName(stop));
      if (!item) {
        const name = rec?.name ?? stopPlaceName(stop);
        if (!name) continue;
        item = newItem(rec ? `rec:${rec.id}` : `stop:${stop.id}`, name, day.date, order);
        if (!rec) register(item, [`n:${norm(name)}`]);
      } else placeDate(item, day.date, order);
      if (rec) setRec(item, rec);
      item.stops.push(stop);
      if (!item.sources.includes("stop")) item.sources.push("stop");
      item.point ??= resolveDayLocation(stop);
    }
  }

  // c. Expenses that name a place, on counted days.
  args.expenses.forEach((x, i) => {
    const date = localDate(x.expense_date);
    if (!date || !dayDates.has(date) || excluded.expenses.has(x.id)) return;
    if (NON_PLACE_EXPENSE_CATEGORIES.has(x.category)) return;
    const name = expensePlaceName(x);
    if (!name && !x.linked_recommendation_id) return;
    const asStop = expenseAsStop(x);
    const rec = recFor(x.linked_recommendation_id, asStop, cityOfDate.get(date));
    if (rec?.status === "skipped") return;
    if (x.linked_recommendation_id && !rec) return;
    const order = 10000 + i;
    let item: TripVisit | null = rec
      ? findRecItem(rec)
      : (items.find((it) => it.date === date && stopNamesLinkedRec(asStop, { name: it.name })) ?? byNameNoRec(name));
    if (!item) {
      item = newItem(rec ? `rec:${rec.id}` : `expense:${x.id}`, rec?.name ?? name, date, order);
      if (!rec) register(item, [`n:${norm(name)}`]);
    } else placeDate(item, date, order);
    if (rec) setRec(item, rec);
    item.expenses.push(x);
    if (!item.sources.includes("expense")) item.sources.push("expense");
  });

  return items.sort(compareVisits);
}

/** Date ascending (no date last), then day order, then name. */
export function compareVisits(a: Pick<TripVisit, "date" | "order" | "name">, b: Pick<TripVisit, "date" | "order" | "name">): number {
  if (a.date !== b.date) {
    if (a.date == null) return 1;
    if (b.date == null) return -1;
    return a.date < b.date ? -1 : 1;
  }
  return a.order - b.order || a.name.localeCompare(b.name);
}

/** Rated first (highest first), then trip order. */
export function rankVisits<T extends Pick<TripVisit, "rating" | "date" | "order" | "name">>(items: readonly T[]): T[] {
  return items.slice().sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || compareVisits(a, b));
}

// ---------------------------------------------------------------- review ("סגירת טיול")

/** A saved recommendation suggested on a day because it is near that day's stops. */
export const NEARBY_WISHLIST_KM = 0.5;

/**
 * A cash withdrawal (ATM): there is no expense category for it, so it is read from the place name
 * and the note. Latin words are whole words ("ATM", "cash", "withdraw", "withdrawal"); Hebrew
 * stems ("משיכ…", "כספומט", "מזומן"). Food and attraction expenses are never one (a place named
 * "Cash Bar" is a place).
 */
const CASH_WORD = /\b(?:atm|cash|withdraw(?:al|als|n)?|withdrew)\b/i;
const CASH_STEM = /משיכ|כספומט|מזומן/;
export function isCashWithdrawal(x: Pick<VisitExpenseRow, "category" | "location_name" | "description">): boolean {
  if (x.category === "food" || x.category === "attraction") return false;
  const text = `${x.location_name ?? ""} ${x.description ?? ""}`;
  return CASH_WORD.test(text) || CASH_STEM.test(text);
}

/** A place that is only cash-withdrawal expenses: no recommendation, no stop. Not a place to review. */
function isCashOnly(v: Pick<TripVisit, "rec" | "stops" | "expenses">): boolean {
  return !v.rec && v.stops.length === 0 && v.expenses.length > 0 && v.expenses.every(isCashWithdrawal);
}

export type ReviewDay = {
  dayId: string;
  date: string;
  /** Places of the day whose recommendation is not visited yet (or that have none). */
  pending: TripVisit[];
  /** Wishlist recommendations within NEARBY_WISHLIST_KM of a stop of the day. */
  nearby: Array<{ rec: VisitRec; km: number }>;
};

/**
 * The "סגירת טיול" list: per counted day, the merged places that are not visited yet, and
 * wishlist recommendations near that day's stops (each on its closest day only; never one that
 * is already a place of the trip).
 */
export function buildReviewDays(args: {
  visits: readonly TripVisit[];
  days: ReadonlyArray<{ id: string; date: string }>;
  /** dayStopPoints result (located stops per day). */
  pointsByDayId: Record<string, readonly LatLng[]>;
  recs: readonly VisitRec[];
}): ReviewDay[] {
  const used = new Set<string>();
  for (const v of args.visits) {
    if (v.rec) used.add(v.rec.id);
  }
  const best = new Map<string, { dayId: string; km: number; date: string }>();
  for (const r of args.recs) {
    if (r.status !== "wishlist" || used.has(r.id)) continue;
    const p = resolveDayLocation(r);
    if (!p) continue;
    for (const d of args.days) {
      for (const s of args.pointsByDayId[d.id] ?? []) {
        const km = haversine({ lat: p.lat, lon: p.lng }, { lat: s.lat, lon: s.lng });
        if (km > NEARBY_WISHLIST_KM) continue;
        const cur = best.get(r.id);
        if (!cur || km < cur.km - 1e-9 || (Math.abs(km - cur.km) <= 1e-9 && d.date < cur.date)) best.set(r.id, { dayId: d.id, km, date: d.date });
      }
    }
  }
  return args.days.map((d) => ({
    dayId: d.id,
    date: d.date,
    pending: args.visits.filter((v) => !v.visited && v.date === d.date && !isCashOnly(v)),
    nearby: args.recs
      .filter((r) => best.get(r.id)?.dayId === d.id)
      .map((rec) => ({ rec, km: best.get(rec.id)!.km }))
      .sort((a, b) => a.km - b.km || a.rec.name.localeCompare(b.rec.name)),
  }));
}

/** Items that must be checked (certain + likely): the pending places, without the optional nearby ones. */
export function requiredReviewCount(days: readonly ReviewDay[]): number {
  return days.reduce((n, d) => n + d.pending.length, 0);
}

/** Items to check on the review screen, the optional nearby ones included. */
export function reviewCount(days: readonly ReviewDay[]): number {
  return days.reduce((n, d) => n + d.pending.length + d.nearby.length, 0);
}

// ---------------------------------------------------------------- review levels

/** How sure we are that a place of the review list was visited. */
export type ReviewLevel = "certain" | "likely" | "far";

export type ReviewLevelItem = Pick<TripVisit, "rec" | "visited" | "stops" | "expenses" | "date">;

/**
 * Review level of one place of the "סגירת טיול" list. Pure.
 *  - null: nothing to review (already visited, or not on a counted day: a future day is never
 *    certain or likely).
 *  - far: no stop or expense of the trip backs it (a saved place near a day's route only).
 *  - certain: it is on a counted day and has an expense linked to it, or a rating / review on its
 *    recommendation.
 *  - likely: any other place on a counted day (the day's pending list).
 * A recommendation that is skipped is never an item (the merge leaves it out), so it has no level.
 */
export function classifyReviewLevel(item: ReviewLevelItem, countedDates: ReadonlySet<string>): ReviewLevel | null {
  if (item.visited || item.rec?.status === "skipped") return null;
  if (!item.date || !countedDates.has(item.date)) return null;
  if (item.stops.length === 0 && item.expenses.length === 0) return "far";
  const rated = !!item.rec && (item.rec.rating != null || !!item.rec.review?.trim());
  const paid = item.expenses.some((x) => !!x.linked_recommendation_id);
  return rated || paid ? "certain" : "likely";
}

export type ReviewDayLevels = {
  dayId: string;
  date: string;
  certain: TripVisit[];
  likely: TripVisit[];
  far: ReviewDay["nearby"];
};

/** The review days split by level (`certain` and `likely` are the day's pending places). */
export function splitReviewLevels(days: readonly ReviewDay[], countedDates: ReadonlySet<string>): ReviewDayLevels[] {
  return days.map((d) => {
    const out: ReviewDayLevels = { dayId: d.dayId, date: d.date, certain: [], likely: [], far: [] };
    for (const v of d.pending) {
      const level = classifyReviewLevel(v, countedDates);
      if (level === "certain") out.certain.push(v);
      else if (level === "likely") out.likely.push(v);
    }
    for (const n of d.nearby) {
      const item: ReviewLevelItem = { rec: n.rec, visited: false, stops: [], expenses: [], date: d.date };
      if (classifyReviewLevel(item, countedDates) === "far") out.far.push(n);
    }
    return out;
  });
}

// ---------------------------------------------------------------- hero photo candidates

/** At most this many places in the "בחר תמונה" gallery (each one is a Places photo request). */
export const HERO_CANDIDATES_MAX = 12;

/**
 * Recommendations whose Google photo can be the summary's hero: type attraction, from Google
 * Places (provider_place_id set), and a place of this trip (a merged place that is visited or on
 * a counted day's stops) or linked from any stop of the itinerary. Never skipped, never a place
 * visited before the trip, one row per place (merged duplicates and same name folded).
 * Rated first, then visited, then name.
 */
export function heroCandidates(args: {
  recs: readonly VisitRec[];
  stopsByDayId: Record<string, readonly VisitStopRow[]>;
  visits: readonly TripVisit[];
}): VisitRec[] {
  const byId = new Map(args.recs.map((r) => [r.id, r] as const));
  const picked: VisitRec[] = [];
  for (const v of args.visits) if (v.rec && (v.visited || v.stops.length > 0)) picked.push(v.rec);
  for (const list of Object.values(args.stopsByDayId)) {
    for (const s of list) {
      const r = s.linked_recommendation_id ? byId.get(s.linked_recommendation_id) : undefined;
      if (r) picked.push(r);
    }
  }
  const seen = new Set<string>();
  return picked
    .filter((r) => r.type === "attraction" && !!r.provider_place_id && r.status !== "skipped")
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0) || Number(b.status === "visited") - Number(a.status === "visited") || a.name.localeCompare(b.name))
    .filter((r) => {
      const keys = [`n:${norm(r.name)}`, `p:${r.provider_place_id}`];
      if (keys.some((k) => seen.has(k))) return false;
      keys.forEach((k) => seen.add(k));
      return true;
    })
    .slice(0, HERO_CANDIDATES_MAX);
}
