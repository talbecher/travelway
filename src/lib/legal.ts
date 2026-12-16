/** Shared facts of the public legal pages (/privacy, /terms). */
export const LEGAL_CONTACT_EMAIL = "talbecher24@gmail.com";
/** Update when either page's content changes. */
export const LEGAL_UPDATED = "16 בדצמבר 2026";
export const PUBLIC_LEGAL_PATHS = ["/privacy", "/terms"] as const;

/** True for the pages that must open without signing in (outside AuthGate and the app shell). */
export function isPublicLegalPath(pathname: string): boolean {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return (PUBLIC_LEGAL_PATHS as readonly string[]).includes(clean);
}

/** An invitation link: /join/<token>. */
export function isJoinPath(pathname: string): boolean {
  return /^\/join\/[^/]+\/?$/.test(pathname);
}

/**
 * Pages rendered outside AuthGate and the app shell: the legal pages, and invitation links
 * (JoinRoute shows its own sign-in, joins, then hands over to the app).
 */
export function isGateExemptPath(pathname: string): boolean {
  return isPublicLegalPath(pathname) || isJoinPath(pathname);
}
