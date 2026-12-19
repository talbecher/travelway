import { z } from "zod";
import { isSavedPlaceId, resolveSavedPlace, savedPlaceLocation, type SavedPlaceRec } from "./saved-place-link";
import { supabase } from "@/integrations/supabase/client";
import { JSON_ERROR_HE, looseDate, looseDayNumber, looseTime, pickJson } from "@/lib/ai-json";

export const ENTRY_TYPES = [
  "attraction",
  "food",
  "transport",
  "note",
  "flight",
  "hotel_checkin",
] as const;
export type ImportEntryType = (typeof ENTRY_TYPES)[number];

export const REC_TYPES = ["food", "attraction", "hotel"] as const;
export type ImportRecType = (typeof REC_TYPES)[number];

export type ParsedEntry = {
  day_number: number;
  title: string;
  entry_type: ImportEntryType;
  time_of_day: string | null;
  location_name: string | null;
  description: string | null;
  icon_emoji: string | null;
  /** A saved place the AI based this stop on; linked only after resolveSavedPlace accepts it. */
  saved_place_id?: string | null;
};

export type ParsedRec = {
  name: string;
  type: ImportRecType;
  city: string | null;
  notes: string | null;
  booking_deadline: string | null;
  booking_time: string | null;
  booking_url: string | null;
  booking_note: string | null;
  latitude?: number | null;
  longitude?: number | null;
  google_maps_url?: string | null;
};

export type SkipCounts = { missingName: number; badDay: number; invalid: number };

export type ParseResult = {
  entries: ParsedEntry[];
  recs: ParsedRec[];
  skipped: number;
  /** Why items were skipped (sums to `skipped`). */
  skippedBy: SkipCounts;
  error?: string;
};

export type ParseOptions = {
  /** Trip day dates → day_number, so a day given by "date" instead of "day_number" is placed. */
  dayByDate?: Record<string, number>;
  /** Paste flows: read "9am", "8 בערב", "בבוקר" and "יום 3". Off for the chat API (strict as before). */
  loose?: boolean;
};

const nullableStr = z
  .union([z.string(), z.number(), z.null(), z.undefined()])
  .transform((v) => {
    if (v == null) return null;
    const s = String(v).trim();
    return s ? s : null;
  });

const entrySchema = z.object({
  title: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
  entry_type: nullableStr,
  time_of_day: nullableStr,
  location_name: nullableStr,
  description: nullableStr,
  icon_emoji: nullableStr,
  saved_place_id: nullableStr,
});

const daySchema = z.object({
  day_number: z.union([z.number(), z.string()]).optional(),
  date: z.unknown().optional(),
  entries: z.array(z.unknown()).optional(),
});

const recSchema = z.object({
  name: z.union([z.string(), z.number()]).transform((v) => String(v).trim()),
  type: nullableStr,
  city: nullableStr,
  notes: nullableStr,
  booking_deadline: nullableStr,
  booking_time: nullableStr,
  booking_url: nullableStr,
  booking_note: nullableStr,
  latitude: z.number().min(-90).max(90).nullish(),
  longitude: z.number().min(-180).max(180).nullish(),
  google_maps_url: nullableStr,
});

const rootSchema = z.object({
  version: z.unknown().optional(),
  itinerary: z.array(z.unknown()).optional(),
  recommendations: z.array(z.unknown()).optional(),
});

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Brings the shapes chat models actually return to the import contract: the usual object, an
 * object with "days" / "places" instead, or a root array of days, of entries or of places.
 */
export function normalizeImportRoot(v: unknown): { itinerary?: unknown[]; recommendations?: unknown[] } | null {
  if (isObj(v)) {
    const itinerary = Array.isArray(v.itinerary) ? v.itinerary : Array.isArray(v.days) ? v.days : undefined;
    const recommendations = Array.isArray(v.recommendations) ? v.recommendations : Array.isArray(v.places) ? v.places : undefined;
    if (!itinerary && !recommendations) return null;
    return { itinerary, recommendations };
  }
  if (!Array.isArray(v) || !v.length || !v.every(isObj)) return null;
  const items = v as Record<string, unknown>[];
  if (items.every((x) => Array.isArray(x.entries))) return { itinerary: items };
  if (items.every((x) => "title" in x)) {
    // Entries carrying their own day: group them into days, keeping their order.
    const days = new Map<string, { day_number?: unknown; date?: unknown; entries: unknown[] }>();
    for (const x of items) {
      const key = `${String(x.day_number ?? "")}|${String(x.date ?? "")}`;
      if (!days.has(key)) days.set(key, { day_number: x.day_number, date: x.date, entries: [] });
      const { day_number: _d, date: _t, ...entry } = x;
      days.get(key)!.entries.push(entry);
    }
    return { itinerary: [...days.values()] };
  }
  if (items.every((x) => "name" in x)) return { recommendations: items };
  return null;
}

/** JSON text of the last JSON object or array in a pasted answer (see pickJson), or null. */
export function extractJsonBlock(raw: string): string | null {
  const r = pickJson(raw, () => true);
  return r.ok ? JSON.stringify(r.value) : null;
}

function normTime(v: string | null): string | null {
  if (!v) return null;
  const m = v.match(/(\d{1,2})[:.](\d{2})/);
  if (!m) return null;
  const h = Math.min(23, parseInt(m[1], 10));
  const mi = Math.min(59, parseInt(m[2], 10));
  return `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
}

function normDate(v: string | null): string | null {
  if (!v) return null;
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

function normUrl(v: string | null): string | null {
  if (!v) return null;
  return /^https?:\/\//i.test(v) ? v : null;
}

function normEntryType(v: string | null): ImportEntryType {
  const s = (v ?? "").toLowerCase().trim();
  if ((ENTRY_TYPES as readonly string[]).includes(s)) return s as ImportEntryType;
  if (s === "hotel" || s === "lodging" || s === "checkin") return "hotel_checkin";
  if (s === "restaurant" || s === "meal") return "food";
  if (s === "travel" || s === "train" || s === "bus") return "transport";
  return "attraction";
}

function normRecType(v: string | null): ImportRecType {
  const s = (v ?? "").toLowerCase().trim();
  if ((REC_TYPES as readonly string[]).includes(s)) return s as ImportRecType;
  if (s === "restaurant" || s === "meal") return "food";
  if (s === "lodging" || s === "hotel_checkin") return "hotel";
  return "attraction";
}

export function defaultIcon(t: ImportEntryType): string {
  switch (t) {
    case "food":
      return "🍜";
    case "transport":
      return "🚆";
    case "flight":
      return "✈️";
    case "hotel_checkin":
      return "🏨";
    case "note":
      return "📝";
    default:
      return "⛩";
  }
}

export function parseAIResponse(raw: string, validDayNumbers?: number[], opts: ParseOptions = {}): ParseResult {
  const skippedBy: SkipCounts = { missingName: 0, badDay: 0, invalid: 0 };
  const empty: ParseResult = { entries: [], recs: [], skipped: 0, skippedBy };
  const picked = pickJson(raw, (v) => normalizeImportRoot(v) !== null);
  if (!picked.ok) {
    // A JSON value was found but none had the expected shape.
    const anyJson = picked.error === "not_found" && pickJson(raw, () => true).ok;
    return { ...empty, error: anyJson ? JSON_ERROR_HE.format : JSON_ERROR_HE[picked.error] };
  }

  const root = rootSchema.safeParse(normalizeImportRoot(picked.value));
  if (!root.success) return { ...empty, error: JSON_ERROR_HE.format };

  const allowedDays = validDayNumbers && validDayNumbers.length ? new Set(validDayNumbers) : null;
  const singleDay = allowedDays && allowedDays.size === 1 ? [...allowedDays][0] : null;
  const entries: ParsedEntry[] = [];
  const recs: ParsedRec[] = [];
  const time = opts.loose ? looseTime : normTime;

  const dayOf = (d: { day_number?: unknown; date?: unknown }): number | null => {
    const date = looseDate(d.date);
    if (date && opts.dayByDate && opts.dayByDate[date] != null) return opts.dayByDate[date];
    const n = opts.loose ? looseDayNumber(d.day_number) : d.day_number === undefined ? NaN : Number(d.day_number);
    if (n != null && Number.isFinite(n)) return n;
    // Only one day can receive entries (day import): an entry list without a day goes there.
    if (opts.loose && singleDay != null && d.day_number === undefined && d.date === undefined) return singleDay;
    return null;
  };

  for (const rawDay of root.data.itinerary ?? []) {
    const d = daySchema.safeParse(rawDay);
    if (!d.success) {
      skippedBy.invalid += 1;
      continue;
    }
    const dayNumber = dayOf(d.data);
    if (dayNumber == null || (allowedDays && !allowedDays.has(dayNumber))) {
      skippedBy.badDay += (d.data.entries ?? []).length || 1;
      continue;
    }
    for (const rawEntry of d.data.entries ?? []) {
      if (isObj(rawEntry) && (rawEntry.title == null || String(rawEntry.title).trim() === "")) {
        skippedBy.missingName += 1;
        continue;
      }
      const e = entrySchema.safeParse(rawEntry);
      if (!e.success) {
        skippedBy.invalid += 1;
        continue;
      }
      if (!e.data.title) {
        skippedBy.missingName += 1;
        continue;
      }
      const entry_type = normEntryType(e.data.entry_type);
      entries.push({
        day_number: dayNumber,
        title: e.data.title.slice(0, 200),
        entry_type,
        time_of_day: time(e.data.time_of_day),
        location_name: e.data.location_name,
        description: e.data.description,
        icon_emoji: e.data.icon_emoji ?? defaultIcon(entry_type),
        ...(isSavedPlaceId(e.data.saved_place_id) ? { saved_place_id: e.data.saved_place_id.trim().toLowerCase() } : {}),
      });
    }
  }

  for (const rawRec of root.data.recommendations ?? []) {
    if (isObj(rawRec) && (rawRec.name == null || String(rawRec.name).trim() === "")) {
      skippedBy.missingName += 1;
      continue;
    }
    const r = recSchema.safeParse(rawRec);
    if (!r.success) {
      skippedBy.invalid += 1;
      continue;
    }
    if (!r.data.name) {
      skippedBy.missingName += 1;
      continue;
    }
    recs.push({
      name: r.data.name.slice(0, 200),
      type: normRecType(r.data.type),
      city: r.data.city,
      notes: r.data.notes,
      booking_deadline: normDate(r.data.booking_deadline),
      booking_time: time(r.data.booking_time),
      booking_url: normUrl(r.data.booking_url),
      booking_note: r.data.booking_note,
      latitude: r.data.latitude,
      longitude: r.data.longitude,
      google_maps_url: normUrl(r.data.google_maps_url),
    });
  }

  const skipped = skippedBy.missingName + skippedBy.badDay + skippedBy.invalid;
  if (!entries.length && !recs.length) {
    return { entries, recs, skipped, skippedBy, error: JSON_ERROR_HE.empty };
  }
  return { entries, recs, skipped, skippedBy };
}

export function normalizeName(s: string): string {
  return s.toLowerCase().replace(/[\s'"׳״.,\-–—()]/g, "");
}

/* ---------- writing to the database ---------- */

export type PlaceLookup = (query: string, recommendation?: ParsedRec) => Promise<{
  latitude: number;
  longitude: number;
  address: string | null;
  city: string | null;
  google_maps_url: string | null;
  photo_url: string | null;
  rating: number | null;
  ratingCount: number | null;
  provider_place_id?: string | null;
} | null>;

type OrderItem = { id: string; time: string | null };

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Sorts a day's entries by time of day while keeping items without a time
 * attached to the item they currently follow (notes stay in place).
 * Returns the ids in their merged order.
 */
export function mergeByTime(items: OrderItem[]): string[] {
  const groups: Array<{ time: string | null; ids: string[]; idx: number }> = [];
  for (const it of items) {
    const time = it.time && TIME_RE.test(it.time) ? it.time : null;
    if (time || groups.length === 0) {
      groups.push({ time, ids: [it.id], idx: groups.length });
    } else {
      groups[groups.length - 1]!.ids.push(it.id);
    }
  }
  const sorted = [...groups].sort((a, b) => {
    if (a.time === b.time) return a.idx - b.idx;
    if (!a.time) return -1;
    if (!b.time) return 1;
    return a.time < b.time ? -1 : 1;
  });
  return sorted.flatMap((g) => g.ids);
}

export async function applyEntries(
  entries: ParsedEntry[],
  dayIdByNumber: Map<number, string>,
  lookup?: PlaceLookup,
  savedPlaces?: ReadonlyMap<string, SavedPlaceRec>
): Promise<number> {
  if (!entries.length) return 0;

  const dayIds = Array.from(new Set(entries.map((e) => dayIdByNumber.get(e.day_number)).filter(Boolean))) as string[];
  const orderByDay = new Map<string, number>();
  if (dayIds.length) {
    const { data } = await supabase
      .from("day_entries")
      .select("day_id, display_order")
      .in("day_id", dayIds);
    for (const row of data ?? []) {
      const cur = orderByDay.get(row.day_id) ?? -1;
      orderByDay.set(row.day_id, Math.max(cur, row.display_order ?? 0));
    }
  }

  const rows: Array<Record<string, unknown>> = [];
  for (const e of entries) {
    const dayId = dayIdByNumber.get(e.day_number);
    if (!dayId) continue;
    const next = (orderByDay.get(dayId) ?? -1) + 1;
    orderByDay.set(dayId, next);

    // A saved place the stop still names: link it and take its location (never the AI's).
    const saved = savedPlaces ? resolveSavedPlace(e, savedPlaces) : null;
    let place: Awaited<ReturnType<PlaceLookup>> | null = null;
    if (!saved && lookup && e.entry_type !== "note") {
      place = await lookup(e.location_name || e.title);
    }
    if (saved) {
      rows.push({
        day_id: dayId,
        title: e.title,
        entry_type: e.entry_type,
        time_of_day: e.time_of_day,
        description: e.description,
        icon_emoji: e.icon_emoji ?? defaultIcon(e.entry_type),
        location_name: e.location_name ?? saved.name,
        ...savedPlaceLocation(saved),
        linked_recommendation_id: saved.id,
        display_order: next,
      });
      continue;
    }

    rows.push({
      day_id: dayId,
      title: e.title,
      entry_type: e.entry_type,
      time_of_day: e.time_of_day,
      description: e.description,
      icon_emoji: e.icon_emoji ?? defaultIcon(e.entry_type),
      location_name: e.location_name ?? place?.address ?? null,
      latitude: place?.latitude ?? null,
      longitude: place?.longitude ?? null,
      google_maps_url: place?.google_maps_url ?? null,
      photo_url: place?.photo_url ?? null,
      display_order: next,
    });
  }

  if (!rows.length) return 0;
  const { error } = await supabase.from("day_entries").insert(rows as never);
  if (error) throw error;

  await resortDaysByTime(Array.from(new Set(rows.map((r) => r["day_id"] as string))));
  return rows.length;
}

/** Re-writes display_order for the given days so entries follow their time of day. */
export async function resortDaysByTime(dayIds: string[]): Promise<void> {
  for (const dayId of dayIds) {
    const { data, error } = await supabase
      .from("day_entries")
      .select("id, time_of_day, display_order")
      .eq("day_id", dayId)
      .order("display_order")
      .order("created_at");
    if (error || !data?.length) continue;

    const ordered = mergeByTime(data.map((d) => ({ id: d.id, time: d.time_of_day })));
    const currentById = new Map(data.map((d) => [d.id, d.display_order ?? 0]));
    const updates = ordered
      .map((id, i) => ({ id, i }))
      .filter(({ id, i }) => currentById.get(id) !== i);

    for (const u of updates) {
      await supabase.from("day_entries").update({ display_order: u.i }).eq("id", u.id);
    }
  }
}


export async function applyRecs(
  tripId: string,
  recs: ParsedRec[],
  lookup?: PlaceLookup
): Promise<number> {
  if (!recs.length) return 0;
  const rows: Array<Record<string, unknown>> = [];

  for (const r of recs) {
    const place = lookup ? await lookup(r.name, r) : null;
    rows.push({
      trip_id: tripId,
      name: r.name,
      type: r.type,
      city: r.city ?? place?.city ?? null,
      address: place?.address ?? null,
      notes: r.notes,
      latitude: r.latitude ?? place?.latitude ?? null,
      longitude: r.longitude ?? place?.longitude ?? null,
      google_maps_url: r.google_maps_url ?? place?.google_maps_url ?? null,
      provider: place?.provider_place_id ? 'google' : null,
      provider_place_id: place?.provider_place_id ?? null,
      booking_deadline: r.booking_deadline,
      booking_time: r.booking_time,
      booking_url: r.booking_url,
      booking_note: r.booking_note,
      booking_status: r.booking_deadline ? "none" : null,
    });
  }

  const { error } = await supabase.from("recommendations").insert(rows as never);
  if (error) throw error;
  return rows.length;
}

/* ---------- day-import duplicate detection (UI-level guard only) ---------- */

export type DupExact = "existing" | "in_import" | null;
export type DupInfo = { exact: DupExact; otherTime: boolean };
type NameTime = { title: string | null; time_of_day: string | null };

/** trim + collapse whitespace + lowercase. Nothing else. */
export function normalizeEntryName(s: string | null | undefined): string {
  return (s ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function timeKey(t: string | null | undefined): string {
  return normTime(t ?? null) ?? "";
}

/**
 * Classifies each imported entry against the day's existing entries and the
 * earlier entries of the same import. Same name + same time (both missing
 * counts as same) is an exact duplicate; same name at another time is a warning.
 */
export function classifyDayDuplicates(entries: NameTime[], existing: NameTime[]): DupInfo[] {
  const existExact = new Set<string>();
  const existTimesByName = new Map<string, Set<string>>();
  for (const x of existing) {
    const n = normalizeEntryName(x.title);
    if (!n) continue;
    const t = timeKey(x.time_of_day);
    existExact.add(`${n}|${t}`);
    if (!existTimesByName.has(n)) existTimesByName.set(n, new Set());
    existTimesByName.get(n)!.add(t);
  }
  const importTimesByName = new Map<string, Set<string>>();
  for (const e of entries) {
    const n = normalizeEntryName(e.title);
    if (!importTimesByName.has(n)) importTimesByName.set(n, new Set());
    importTimesByName.get(n)!.add(timeKey(e.time_of_day));
  }
  const seen = new Set<string>();
  return entries.map((e) => {
    const n = normalizeEntryName(e.title);
    const t = timeKey(e.time_of_day);
    const key = `${n}|${t}`;
    let exact: DupExact = null;
    if (existExact.has(key)) exact = "existing";
    else if (seen.has(key)) exact = "in_import";
    seen.add(key);
    const times = new Set([...(existTimesByName.get(n) ?? []), ...(importTimesByName.get(n) ?? [])]);
    times.delete(t);
    return { exact, otherTime: times.size > 0 };
  });
}

/* ---------- day replace (single-day import, server-side atomic) ---------- */

export type ReplacePrep = {
  fingerprint: string;
  remove_count: number;
  keep_count: number;
  protected: Array<{ id: string; title: string; time_of_day: string | null; reason: "hotel" | "booked" }>;
};

export type ReplaceRow = {
  entry_type: ImportEntryType;
  title: string;
  description: string | null;
  time_of_day: string | null;
  location_name: string | null;
  google_maps_url: string | null;
  icon_emoji: string;
  latitude: number | null;
  longitude: number | null;
  photo_url: string | null;
};

export type ReplaceOutcome =
  | { status: "done" | "already_applied"; removed: number; kept: number; added: number }
  | { status: "day_changed" | "request_conflict" | "in_progress" };

/** Read-only: fingerprint + counts + protected stops, all from the server's single rule. */
export async function prepareDayReplace(dayId: string): Promise<ReplacePrep> {
  const { data, error } = await supabase.rpc("prepare_day_replace", { _day_id: dayId });
  if (error) throw error;
  return data as unknown as ReplacePrep;
}

/** Builds only the new rows (and optional Google completion). Ordering/protection happen on the server. */
export async function prepareReplaceRows(
  entries: ParsedEntry[],
  lookup?: PlaceLookup,
  savedPlaces?: ReadonlyMap<string, SavedPlaceRec>
): Promise<ReplaceRow[]> {
  const out: ReplaceRow[] = [];
  for (const e of entries) {
    // replace_day_entries does not accept links: a saved place gives only its location here.
    const saved = savedPlaces ? resolveSavedPlace(e, savedPlaces) : null;
    if (saved) {
      out.push({
        entry_type: e.entry_type,
        title: e.title,
        description: e.description,
        time_of_day: e.time_of_day,
        location_name: e.location_name ?? saved.name,
        icon_emoji: e.icon_emoji ?? defaultIcon(e.entry_type),
        ...savedPlaceLocation(saved),
        photo_url: null,
      });
      continue;
    }
    let place: Awaited<ReturnType<PlaceLookup>> | null = null;
    if (lookup && e.entry_type !== "note") place = await lookup(e.location_name || e.title);
    out.push({
      entry_type: e.entry_type,
      title: e.title,
      description: e.description,
      time_of_day: e.time_of_day,
      location_name: e.location_name ?? place?.address ?? null,
      google_maps_url: place?.google_maps_url ?? null,
      icon_emoji: e.icon_emoji ?? defaultIcon(e.entry_type),
      latitude: place?.latitude ?? null,
      longitude: place?.longitude ?? null,
      photo_url: place?.photo_url ?? null,
    });
  }
  return out;
}

export class ReplaceTransportError extends Error {}

export async function replaceDayEntries(args: {
  dayId: string;
  fingerprint: string;
  requestId: string;
  rows: ReplaceRow[];
  snapshotName: string;
}): Promise<ReplaceOutcome> {
  let res;
  try {
    res = await supabase.rpc("replace_day_entries", {
      _day_id: args.dayId,
      _expected_fingerprint: args.fingerprint,
      _request_id: args.requestId,
      _entries: args.rows as never,
      _snapshot_name: args.snapshotName,
    });
  } catch (e) {
    throw new ReplaceTransportError(e instanceof Error ? e.message : "network");
  }
  if (res.error) {
    // No HTTP status / code means the response never arrived — outcome unknown.
    if (!res.error.code && /fetch|network|load failed/i.test(res.error.message ?? "")) {
      throw new ReplaceTransportError(res.error.message);
    }
    throw res.error;
  }
  return res.data as unknown as ReplaceOutcome;
}

/** After a lost response: read the run log. Throws if the check itself fails (outcome stays unknown). */
export async function checkReplaceRun(
  dayId: string,
  requestId: string
): Promise<{ status: "done" | "day_changed" | "pending" | "absent"; result: { removed: number; kept: number; added: number } | null }> {
  const { data, error } = await supabase
    .from("day_replace_runs")
    .select("status, result")
    .eq("day_id", dayId)
    .eq("request_id", requestId)
    .maybeSingle();
  if (error) throw error;
  const status = (data?.status as "done" | "day_changed" | "pending" | undefined) ?? "absent";
  return { status, result: (data?.result as { removed: number; kept: number; added: number } | null) ?? null };
}
