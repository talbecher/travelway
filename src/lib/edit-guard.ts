/**
 * Pure helpers for data-loss protection on edit and delete (no Supabase, no React):
 * which fields an edit really changes (and their values before it, for "בטל"), which non-empty
 * fields it would empty (asked before saving), and the row an undone delete inserts again.
 */
export type Row = Record<string, unknown>;

/** Numeric columns arrive as strings or numbers depending on the query; compare them by value. */
const NUMERIC_KEYS = new Set([
  "latitude", "longitude", "amount_ils", "amount_foreign", "price_per_night_ils", "total_cost_ils",
  "rating", "post_stay_rating", "google_rating", "google_rating_count", "display_order",
]);

export function isBlank(v: unknown): boolean {
  return v == null || (typeof v === "string" && v.trim() === "");
}

export function sameValue(key: string, a: unknown, b: unknown): boolean {
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  if (NUMERIC_KEYS.has(key)) {
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) return Math.abs(na - nb) < 1e-9;
  }
  if (typeof a === "object" || typeof b === "object") return JSON.stringify(a) === JSON.stringify(b);
  return a === b;
}

/**
 * Only the keys of `patch` whose value differs from `before`, and `prev`: those keys' values
 * before the edit, exactly as stored (null for a missing key), so an undo writes them back.
 */
export function diffPatch<T extends Row>(before: Row, patch: T): { patch: Partial<T>; prev: Partial<T>; keys: string[] } {
  const out: Row = {};
  const prev: Row = {};
  const keys: string[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined) continue;
    if (sameValue(k, before[k], v)) continue;
    out[k] = v;
    prev[k] = before[k] ?? null;
    keys.push(k);
  }
  return { patch: out as Partial<T>, prev: prev as Partial<T>, keys };
}

/** Text fields whose emptying asks first, with the name the question uses. */
export const EMPTIABLE_FIELD_LABELS: Record<string, string> = {
  title: "הכותרת",
  name: "השם",
  hotel_name: "שם המלון",
  description: "התיאור",
  notes: "ההערות",
  review: "הביקורת",
  post_stay_review: "הביקורת",
  location_name: "שם המקום",
  address: "הכתובת",
  city_label: "העיר",
  time_of_day: "השעה",
};

/** Pseudo-field for a point (latitude + longitude) that the edit removes. */
export const LOCATION_FIELD = "location";
export const LOCATION_LABEL = "המיקום";

/**
 * Fields that were non-empty before and that `patch` empties (text cleared, time removed), plus
 * `location` when a stored point is removed. Untouched keys never count.
 */
export function emptiedFields(before: Row, patch: Row, fields: readonly string[] = Object.keys(EMPTIABLE_FIELD_LABELS)): string[] {
  const out: string[] = [];
  for (const f of fields) {
    if (!(f in patch) || patch[f] === undefined) continue;
    if (!isBlank(before[f]) && isBlank(patch[f])) out.push(f);
  }
  const hadPoint = before.latitude != null && before.longitude != null;
  const touchesPoint = ("latitude" in patch && patch.latitude !== undefined) || ("longitude" in patch && patch.longitude !== undefined);
  if (hadPoint && touchesPoint && (patch.latitude === null || patch.longitude === null)) out.push(LOCATION_FIELD);
  return out;
}

export function fieldLabel(key: string): string {
  if (key === LOCATION_FIELD) return LOCATION_LABEL;
  return EMPTIABLE_FIELD_LABELS[key] ?? key;
}

/** "מחקת את התיאור. לשמור בכל זאת?" / "מחקת את התיאור ואת השעה. ..." */
export function emptiedQuestion(keys: readonly string[]): string {
  const labels = [...new Set(keys.map(fieldLabel))];
  const joined = labels.length <= 1
    ? labels.join("")
    : `${labels.slice(0, -1).join(", ")} ואת ${labels[labels.length - 1]}`;
  return `מחקת את ${joined}. לשמור בכל זאת?`;
}

/** True when any value differs from its initial value (the form has unsaved changes). */
export function isDirty(initial: Row, current: Row): boolean {
  const keys = new Set([...Object.keys(initial), ...Object.keys(current)]);
  for (const k of keys) {
    const a = initial[k];
    const b = current[k];
    // A field the form shows as "" for a stored null is not a change.
    if (isBlank(a) && isBlank(b)) continue;
    if (!sameValue(k, a, b)) return true;
  }
  return false;
}

/** Columns the database fills itself and that an insert must not send. */
export const GENERATED_COLUMNS: Record<string, readonly string[]> = {
  recommendations: ["name_norm"],
};

/**
 * The row an undone delete inserts again: every stored column (read with select("*")) with the
 * same id, without the columns the database generates.
 */
export function restorableRow(table: string, row: Row, extraOmit: readonly string[] = []): Row {
  const omit = new Set([...(GENERATED_COLUMNS[table] ?? []), ...extraOmit]);
  const out: Row = {};
  for (const [k, v] of Object.entries(row)) {
    if (omit.has(k) || v === undefined) continue;
    out[k] = v;
  }
  return out;
}
