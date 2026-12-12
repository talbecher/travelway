/**
 * Trip cover photo (uploaded by a trip member): pure rules. The file lives in the private bucket
 * "trip-files" at {trip_id}/cover/{uuid}.jpg (migration 0019: members may insert, read and delete
 * exactly there), and trips.cover_photo_path (0018) points to it, so every member sees it.
 * The signed URL is short-lived component state only: never stored, never in the persisted
 * React Query cache.
 */

export const COVER_BUCKET = "trip-files";
/** Widest the uploaded image may be after the client-side resize (height follows the ratio). */
export const COVER_MAX_WIDTH = 1600;
export const COVER_JPEG_QUALITY = 0.85;
/** Largest file we try to decode (a phone photo is far below; this only stops absurd input). */
export const COVER_MAX_INPUT_BYTES = 40 * 1024 * 1024;
/** Signed URL lifetime, seconds. */
export const COVER_URL_TTL = 3600;

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const COVER_PATH_RE = new RegExp(`^(${UUID})/cover/([^/]+)$`, "i");

/** {trip_id}/cover/{id}.jpg — the only shape the storage policies allow. */
export function coverPathFor(tripId: string, fileId: string): string {
  return `${tripId}/cover/${fileId}.jpg`;
}

/** A path the policies accept (exactly two folders, a uuid then "cover"), for this trip when given. */
export function isCoverPath(path: string | null | undefined, tripId?: string | null): boolean {
  const m = COVER_PATH_RE.exec(path ?? "");
  if (!m) return false;
  return !tripId || m[1].toLowerCase() === tripId.toLowerCase();
}

/**
 * Size after the resize: at most `maxWidth` wide, ratio kept, never enlarged, whole pixels (≥ 1).
 */
export function coverResize(width: number, height: number, maxWidth = COVER_MAX_WIDTH): { width: number; height: number; scaled: boolean } {
  const w = Math.max(1, Math.round(Number.isFinite(width) ? width : 1));
  const h = Math.max(1, Math.round(Number.isFinite(height) ? height : 1));
  if (w <= maxWidth) return { width: w, height: h, scaled: false };
  const scale = maxWidth / w;
  return { width: maxWidth, height: Math.max(1, Math.round(h * scale)), scaled: true };
}

export type HeroSource =
  | { kind: "cover"; url: string | null }
  | { kind: "google"; url: string; recId: string }
  | { kind: "theme"; url: null };

/**
 * Which picture the hero and the share image use:
 *  1. the uploaded cover (trips.cover_photo_path, shared by all members) — while its URL is being
 *     signed the url is null and the theme background shows (no flash of the Google photo);
 *     if it cannot be loaded at all, the next choice is used;
 *  2. the Google photo picked on this device (#53, localStorage);
 *  3. the destination theme background.
 */
export function pickHeroSource(args: {
  coverPath: string | null | undefined;
  coverUrl: string | null;
  coverFailed: boolean;
  google: { recId: string; url: string } | null;
}): HeroSource {
  if (args.coverPath && !args.coverFailed) return { kind: "cover", url: args.coverUrl };
  if (args.google?.url) return { kind: "google", url: args.google.url, recId: args.google.recId };
  return { kind: "theme", url: null };
}

/** When to sign again: a minute before the URL expires (at least 10 s from now). */
export function coverRefreshDelayMs(ttlSeconds = COVER_URL_TTL): number {
  return Math.max(10_000, (ttlSeconds - 60) * 1000);
}
