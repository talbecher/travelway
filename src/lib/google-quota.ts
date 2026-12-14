/**
 * Daily Google Places quota per user (UTC day), counted in units = Google requests.
 * Pure: limits, units and the decision on the RPC answer live here; the RPC call itself is
 * injected (google-quota.server.ts binds it to supabaseAdmin). The SQL side
 * (`consume_google_quota`, migration 0021) only checks ranges: units 1–10, limit ≥ units.
 * Any answer other than "ok" (limit reached, invalid input, RPC error, thrown error) means:
 * do not call Google, return `error: "quota_exceeded"` in the function's usual response shape.
 */

export type GoogleQuotaKind =
  | "autocomplete"
  | "details"
  | "photo"
  | "destination"
  | "nearby"
  | "identity"
  | "media"
  | "discover"
  | "discover_photo";

/** Per-user daily limits, in units (one unit = one Google request). */
export const GOOGLE_QUOTA_LIMITS: Record<GoogleQuotaKind, number> = {
  autocomplete: 300, // autocompletePlaces
  details: 60, // getPlaceDetails
  photo: 60, // getPlacePhotoUrl
  destination: 20, // getDestinationPhoto (up to 2 searches + 2 photos per call)
  nearby: 30, // searchNearbyPlaces
  identity: 100, // matchNewRecommendation, reviewRecommendationIdentities (per row searched)
  media: 80, // recommendationBusinessMedia, HeroPicker included (details + photo)
  discover: 24, // discoverPlaces (1 details + one search per interest), pilot only
  discover_photo: 120, // getDiscoverPhoto, pilot only
};

/** All users together, all kinds, per UTC day. */
export const GOOGLE_QUOTA_GLOBAL_LIMIT = 3000;

/** Most units one reservation may take (matches the SQL range check). */
export const GOOGLE_QUOTA_MAX_UNITS = 10;

export const QUOTA_EXCEEDED = "quota_exceeded" as const;

/** Hebrew messages shown where the plan asks for one; everything else falls back silently. */
export const QUOTA_MESSAGES = {
  search: "הגעתם למכסה היומית של חיפוש Google. אפשר להזין את המקום ידנית, והחיפוש יחזור מחר.",
  identity: "הבדיקה נעצרה: הגעתם למכסה היומית. אפשר להמשיך מחר מאותה נקודה.",
  media: "תמונה ודירוג מ-Google לא זמינים היום (מכסה יומית). נסו שוב מחר.",
} as const;

export type QuotaRpcArgs = {
  _user: string;
  _kind: GoogleQuotaKind;
  _units: number;
  _user_limit: number;
  _global_limit: number;
};

export type QuotaRpc = (args: QuotaRpcArgs) => PromiseLike<{ data: unknown; error: unknown }>;

/** The RPC arguments, or null when the reservation can never be valid (nothing is asked then). */
export function quotaArgs(userId: string, kind: GoogleQuotaKind, units: number): QuotaRpcArgs | null {
  const limit = GOOGLE_QUOTA_LIMITS[kind];
  if (!userId || limit === undefined) return null;
  if (!Number.isInteger(units) || units < 1 || units > GOOGLE_QUOTA_MAX_UNITS || units > limit) return null;
  return { _user: userId, _kind: kind, _units: units, _user_limit: limit, _global_limit: GOOGLE_QUOTA_GLOBAL_LIMIT };
}

/** Only an explicit "ok" without an error allows the Google request. */
export function quotaAllowed(result: { data: unknown; error: unknown } | null | undefined): boolean {
  return !!result && !result.error && result.data === "ok";
}

/** Reserve `units` for `kind`; false (fail closed) on any other answer or a thrown error. */
export async function reserveGoogleQuota(
  rpc: QuotaRpc,
  userId: string,
  kind: GoogleQuotaKind,
  units: number,
): Promise<boolean> {
  const args = quotaArgs(userId, kind, units);
  if (!args) return false;
  try {
    const result = await rpc(args);
    const ok = quotaAllowed(result);
    if (!ok) console.warn(`[google-quota] ${kind} not allowed: ${result?.error ? "rpc_error" : String(result?.data)}`);
    return ok;
  } catch {
    console.warn(`[google-quota] ${kind} not allowed: rpc_threw`);
    return false;
  }
}

/** True when a server response carries the soft quota error. */
export function isQuotaExceeded(response: { error?: unknown } | null | undefined): boolean {
  return response?.error === QUOTA_EXCEEDED;
}
