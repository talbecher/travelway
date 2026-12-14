/**
 * Device-local memory of the Google place_id found for a trip destination (+ city), so the home
 * hero can ask Place Details for one photo (2 quota units) instead of searching again (up to 4).
 * Only the place_id is stored (Google allows caching place IDs); never photo URLs or metadata.
 * Pure: storage is passed in, every read/write is guarded, bad data reads as nothing.
 */

export const DEST_PLACE_STORAGE_KEY = "tw.destPlace.v1";
/** Most destinations kept; the oldest is dropped first. */
export const DEST_PLACE_MAX_ENTRIES = 30;

/** Same shape the server accepts for a place id. */
export const PLACE_ID_RE = /^[A-Za-z0-9_-]{10,300}$/;

export type DestPlaceStorage = Pick<Storage, "getItem" | "setItem">;
type Entry = { placeId: string; at: number };
type Store = Record<string, Entry>;

function normPart(value: string | null | undefined): string {
  return (value ?? "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
}

/** "destination|city", both normalized; null when there is no destination. */
export function destPlaceKey(
  destination: string | null | undefined,
  city: string | null | undefined,
): string | null {
  const dest = normPart(destination);
  if (!dest) return null;
  return `${dest}|${normPart(city)}`;
}

function readStore(storage: DestPlaceStorage | null | undefined): Store {
  if (!storage) return {};
  try {
    const parsed: unknown = JSON.parse(storage.getItem(DEST_PLACE_STORAGE_KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const store: Store = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const entry = value as Partial<Entry> | null;
      if (
        entry &&
        typeof entry.placeId === "string" &&
        PLACE_ID_RE.test(entry.placeId) &&
        typeof entry.at === "number" &&
        Number.isFinite(entry.at)
      ) {
        store[key] = { placeId: entry.placeId, at: entry.at };
      }
    }
    return store;
  } catch {
    return {};
  }
}

function writeStore(storage: DestPlaceStorage | null | undefined, store: Store): void {
  if (!storage) return;
  try {
    storage.setItem(DEST_PLACE_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Full or blocked storage: the next visit simply searches again.
  }
}

export function readDestPlace(
  storage: DestPlaceStorage | null | undefined,
  destination: string | null | undefined,
  city: string | null | undefined,
): string | null {
  const key = destPlaceKey(destination, city);
  if (!key) return null;
  return readStore(storage)[key]?.placeId ?? null;
}

export function rememberDestPlace(
  storage: DestPlaceStorage | null | undefined,
  destination: string | null | undefined,
  city: string | null | undefined,
  placeId: string | null | undefined,
  now = Date.now(),
): void {
  const key = destPlaceKey(destination, city);
  if (!key || !placeId || !PLACE_ID_RE.test(placeId)) return;
  const store = readStore(storage);
  if (store[key]?.placeId === placeId) return;
  store[key] = { placeId, at: now };
  const keys = Object.keys(store).sort((a, b) => store[a].at - store[b].at);
  const excess = Math.max(0, keys.length - DEST_PLACE_MAX_ENTRIES);
  for (const old of keys.slice(0, excess)) delete store[old];
  writeStore(storage, store);
}

/** After NOT_FOUND: drop the stored id so the next request searches again. */
export function forgetDestPlace(
  storage: DestPlaceStorage | null | undefined,
  destination: string | null | undefined,
  city: string | null | undefined,
): void {
  const key = destPlaceKey(destination, city);
  if (!key) return;
  const store = readStore(storage);
  if (!(key in store)) return;
  delete store[key];
  writeStore(storage, store);
}

/** window.localStorage when it can be used, else null (SSR, privacy mode). */
export function browserDestPlaceStorage(): DestPlaceStorage | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}
