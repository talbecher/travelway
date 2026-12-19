/**
 * OAuth 2.1 authorization server for the MCP connector: the pure rules, shared by the server
 * endpoints (src/lib/oauth.server.ts), the consent server functions (src/lib/oauth.functions.ts)
 * and the consent page (/oauth/authorize). No I/O here, so every rule is unit-testable.
 *
 * Storage and the atomic code/refresh logic live in SQL (migration 0027): oauth_exchange_code and
 * oauth_rotate_refresh. One connection = one api_tokens row (kind 'oauth'); the access token has the
 * twpat_ format, so api_resolve_token and /api/mcp accept it unchanged.
 */

// ---------- redirect URIs ----------
// Exact production callbacks, copied from the clients' documentation (nothing guessed):
//   Claude (claude.ai web, Desktop, mobile): https://claude.ai/api/mcp/auth_callback
//   ChatGPT, stable callback when the server supports RFC 9207 `iss` (we do):
//     https://chatgpt.com/connector_platform_oauth_redirect
//   ChatGPT's per-connector fallback form: https://chatgpt.com/connector/oauth/{callback_id}
// Loopback (Claude Code, MCP Inspector) is allowed only with a clear warning on the consent page.
export const PROD_REDIRECT_URIS = [
  "https://claude.ai/api/mcp/auth_callback",
  "https://chatgpt.com/connector_platform_oauth_redirect",
] as const;
const CHATGPT_CALLBACK_RE = /^https:\/\/chatgpt\.com\/connector\/oauth\/[A-Za-z0-9_-]{1,128}$/;
const LOOPBACK_RE = /^http:\/\/(localhost|127\.0\.0\.1)(?::(\d{1,5}))?(\/[A-Za-z0-9._~/-]*)?$/;

export type RedirectKind = "claude" | "chatgpt" | "loopback";

/** Which allowed client a redirect URI belongs to, or null when it is not on the closed list. */
export function redirectKind(uri: unknown): RedirectKind | null {
  if (typeof uri !== "string" || uri.length > 2000) return null;
  if (uri === PROD_REDIRECT_URIS[0]) return "claude";
  if (uri === PROD_REDIRECT_URIS[1] || CHATGPT_CALLBACK_RE.test(uri)) return "chatgpt";
  const m = LOOPBACK_RE.exec(uri);
  if (m && (m[2] === undefined || Number(m[2]) <= 65535)) return "loopback";
  return null;
}

function loopbackParts(uri: string): { host: string; path: string } | null {
  const m = LOOPBACK_RE.exec(uri);
  return m ? { host: m[1], path: m[3] || "/" } : null;
}

/**
 * The requested redirect_uri must be one of the client's registered URIs, exactly. Loopback URIs
 * also match with any port (RFC 8252 7.3: native apps listen on an ephemeral port).
 */
export function redirectMatches(registered: readonly string[], requested: string): boolean {
  if (!redirectKind(requested)) return false;
  if (registered.includes(requested)) return true;
  const r = loopbackParts(requested);
  if (!r) return false;
  return registered.some((u) => {
    const p = loopbackParts(u);
    return !!p && p.host === r.host && p.path === r.path;
  });
}

/** The host the user is sent back to, shown prominently on the consent page. */
export function redirectHost(uri: string): string {
  try {
    return new URL(uri).host;
  } catch {
    return uri;
  }
}

// ---------- scopes ----------
export const OAUTH_SCOPES = ["read", "propose_day", "propose_itinerary", "propose_checklist", "propose_expenses", "upload_documents"] as const;
/** Advertised so clients that need it for refresh tokens (ChatGPT, Claude) ask for it; refresh is always issued. */
export const SCOPES_SUPPORTED = [...OAUTH_SCOPES, "offline_access"];

export type ConsentChoice = { itinerary: boolean; checklist: boolean; expenses: boolean; documents: boolean };
export const DEFAULT_CONSENT: ConsentChoice = { itinerary: true, checklist: true, expenses: true, documents: false };

/** Reading the whole trip is always granted: every propose tool needs the trip context. */
export function consentScopes(c: ConsentChoice): string[] {
  return [
    "read",
    ...(c.itinerary ? ["propose_day", "propose_itinerary"] : []),
    ...(c.checklist ? ["propose_checklist"] : []),
    ...(c.expenses ? ["propose_expenses"] : []),
    ...(c.documents ? ["upload_documents"] : []),
  ];
}

// ---------- endpoints and metadata ----------
export const MCP_PATH = "/api/mcp";
export const AUTHORIZE_PATH = "/oauth/authorize";
export const TOKEN_PATH = "/api/oauth/token";
export const REGISTER_PATH = "/api/oauth/register";
export const PRM_PATH = "/.well-known/oauth-protected-resource";
export const AS_METADATA_PATH = "/.well-known/oauth-authorization-server";

export const mcpResource = (origin: string) => `${origin}${MCP_PATH}`;
export const resourceMetadataUrl = (origin: string) => `${origin}${PRM_PATH}${MCP_PATH}`;

/** RFC 9728 protected resource metadata. `resource` equals the MCP URL exactly. */
export function protectedResourceMetadata(origin: string) {
  return {
    resource: mcpResource(origin),
    authorization_servers: [origin],
    scopes_supported: SCOPES_SUPPORTED,
    bearer_methods_supported: ["header"],
    resource_name: "TravelWay",
  };
}

/** RFC 8414 authorization server metadata. Public clients only (PKCE S256, no secret). */
export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}${AUTHORIZE_PATH}`,
    token_endpoint: `${origin}${TOKEN_PATH}`,
    registration_endpoint: `${origin}${REGISTER_PATH}`,
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    scopes_supported: SCOPES_SUPPORTED,
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${origin}/ai-access`,
  };
}

/** The well-known document for a path, or null when the path is not one of ours. */
export function wellKnownDocument(pathname: string, origin: string): Record<string, unknown> | null {
  if (pathname === PRM_PATH || pathname === `${PRM_PATH}${MCP_PATH}`) return protectedResourceMetadata(origin);
  if (pathname === AS_METADATA_PATH) return authorizationServerMetadata(origin);
  return null;
}

// ---------- the authorization request ----------
const CLIENT_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
export const isClientId = (v: unknown): v is string => typeof v === "string" && CLIENT_ID_RE.test(v);

export type AuthorizeRequest = {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
  resource: string | null;
};

export type AuthorizeParse =
  | { ok: true; req: AuthorizeRequest }
  /** client_id or redirect_uri unusable: never redirect (RFC 6749 4.1.2.1), show the error. */
  | { ok: false; fatal: true }
  /** Anything else: send the error back to the (already checked) redirect URI. */
  | { ok: false; fatal: false; clientId: string; redirectUri: string; state: string | null; error: "invalid_request" | "unsupported_response_type" | "invalid_target" };

const str = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null);

/** Validates the query of /oauth/authorize. The client lookup (registered URIs) happens on the server. */
export function parseAuthorizeParams(q: Record<string, unknown>, origin: string): AuthorizeParse {
  const clientId = str(q.client_id);
  const redirectUri = str(q.redirect_uri);
  if (!clientId || !isClientId(clientId) || !redirectUri || !redirectKind(redirectUri)) return { ok: false, fatal: true };
  const rawState = q.state;
  if (rawState !== undefined && (typeof rawState !== "string" || rawState.length > 1000)) {
    return { ok: false, fatal: false, clientId, redirectUri, state: null, error: "invalid_request" };
  }
  const state = str(rawState);
  const fail = (error: "invalid_request" | "unsupported_response_type" | "invalid_target") => ({ ok: false as const, fatal: false as const, clientId, redirectUri, state, error });
  if (q.response_type !== "code") return fail("unsupported_response_type");
  const codeChallenge = str(q.code_challenge);
  if (q.code_challenge_method !== "S256" || !codeChallenge || !CHALLENGE_RE.test(codeChallenge)) return fail("invalid_request");
  const resource = str(q.resource);
  if (resource !== null && resource !== mcpResource(origin)) return fail("invalid_target");
  return { ok: true, req: { clientId, redirectUri, codeChallenge, state, resource } };
}

/** The redirect back to the client, with RFC 9207 `iss`. */
export function buildRedirect(redirectUri: string, params: Record<string, string | null>, issuer: string): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== null) u.searchParams.set(k, v);
  u.searchParams.set("iss", issuer);
  return u.toString();
}

// ---------- secrets ----------
/** base64url of `bytes` random bytes from crypto.getRandomValues (32 bytes -> 43 chars). */
export function randomToken(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  let bin = "";
  for (const b of buf) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const ACCESS_RE = /^twpat_[A-Za-z0-9_-]{43}$/;
export const REFRESH_RE = /^twrt_[A-Za-z0-9_-]{43}$/;
export const CODE_RE = /^[A-Za-z0-9_-]{43}$/;
export const VERIFIER_RE = /^[A-Za-z0-9._~-]{43,128}$/;
export const newAccessToken = () => `twpat_${randomToken()}`;
export const newRefreshToken = () => `twrt_${randomToken()}`;
export const newAuthCode = () => randomToken();
export const newClientId = () => randomToken(24);

/** The authorization code lives 60 seconds (the database allows at most 10 minutes). */
export const CODE_TTL_MS = 60_000;

/** A client name as shown on the consent page: no control or bidi characters, at most 60 chars. */
export function cleanClientName(v: unknown): string {
  // eslint-disable-next-line no-control-regex -- stripping control characters is the point
  const s = typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "").replace(/\s+/g, " ").trim() : "";
  return (s || "AI client").slice(0, 60);
}

/** The raw consent-page query as strings; null when a parameter repeats (RFC 6749 3.1) or there are too many. */
export function queryToParams(search: string): Record<string, string> | null {
  const p = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const out: Record<string, string> = {};
  for (const k of new Set(p.keys())) {
    if (p.getAll(k).length > 1) return null;
    const v = p.get(k) ?? "";
    if (v.length > 2000) return null;
    out[k] = v;
  }
  return Object.keys(out).length > 20 ? null : out;
}
