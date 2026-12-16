/**
 * An invitation link opened while signed out: Google sign-in navigates the whole page and comes
 * back to "/", so the token is remembered (localStorage, one hour) and used right after sign-in.
 * Pure rules first, then thin storage wrappers that never throw (joining must not depend on
 * storage working). Holds only the share token, nothing else.
 */
export const PENDING_JOIN_KEY = "tw.pendingJoin.v1";
export const PENDING_JOIN_TTL_MS = 60 * 60 * 1000;

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const TOKEN = /^[A-Za-z0-9_-]{8,128}$/;

export function isValidJoinToken(token: unknown): token is string {
  return typeof token === "string" && TOKEN.test(token);
}

export function serializePendingJoin(token: string, now: number): string {
  return JSON.stringify({ token, ts: now });
}

/** The token when the stored value is well-formed and younger than the TTL; otherwise null. */
export function parsePendingJoin(raw: string | null | undefined, now: number): string | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { token?: unknown; ts?: unknown };
    if (!isValidJoinToken(v?.token) || typeof v.ts !== "number" || !Number.isFinite(v.ts)) return null;
    const age = now - v.ts;
    if (age < 0 || age > PENDING_JOIN_TTL_MS) return null;
    return v.token;
  } catch {
    return null;
  }
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function savePendingJoin(token: string, now: number = Date.now(), storage: StorageLike | null = defaultStorage()): void {
  if (!storage || !isValidJoinToken(token)) return;
  try {
    storage.setItem(PENDING_JOIN_KEY, serializePendingJoin(token, now));
  } catch {
    /* storage blocked or full: the link still works if the sign-in does not leave the page */
  }
}

export function readPendingJoin(now: number = Date.now(), storage: StorageLike | null = defaultStorage()): string | null {
  if (!storage) return null;
  try {
    return parsePendingJoin(storage.getItem(PENDING_JOIN_KEY), now);
  } catch {
    return null;
  }
}

export function clearPendingJoin(storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.removeItem(PENDING_JOIN_KEY);
  } catch {
    /* ignore */
  }
}
