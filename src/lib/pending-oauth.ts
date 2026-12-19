/**
 * The OAuth consent page opened while signed out: Google sign-in navigates the whole page and comes
 * back to "/", so the consent URL (path and query only) is remembered for ten minutes and reopened
 * right after sign-in, as for invitation links (pending-join.ts). Only a same-site
 * /oauth/authorize URL is ever stored or returned, so this cannot become an open redirect.
 */
export const PENDING_OAUTH_KEY = "tw.pendingOAuth.v1";
export const PENDING_OAUTH_TTL_MS = 10 * 60 * 1000;

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function isConsentUrl(v: unknown): v is string {
  return typeof v === "string" && v.length <= 4000 && /^\/oauth\/authorize\?[^#\\\s]*$/.test(v);
}

export function parsePendingOAuth(raw: string | null | undefined, now: number): string | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { url?: unknown; ts?: unknown };
    if (!isConsentUrl(v?.url) || typeof v.ts !== "number" || !Number.isFinite(v.ts)) return null;
    const age = now - v.ts;
    return age < 0 || age > PENDING_OAUTH_TTL_MS ? null : v.url;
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

export function savePendingOAuth(url: string, now: number = Date.now(), storage: StorageLike | null = defaultStorage()): void {
  if (!storage || !isConsentUrl(url)) return;
  try {
    storage.setItem(PENDING_OAUTH_KEY, JSON.stringify({ url, ts: now }));
  } catch {
    /* storage blocked: the page still works if the sign-in does not leave it */
  }
}

export function readPendingOAuth(now: number = Date.now(), storage: StorageLike | null = defaultStorage()): string | null {
  if (!storage) return null;
  try {
    return parsePendingOAuth(storage.getItem(PENDING_OAUTH_KEY), now);
  } catch {
    return null;
  }
}

export function clearPendingOAuth(storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.removeItem(PENDING_OAUTH_KEY);
  } catch {
    /* ignore */
  }
}
