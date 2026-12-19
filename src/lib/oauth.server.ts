// OAuth endpoints for the MCP connector. Server only.
//   POST /api/oauth/register   dynamic client registration (RFC 7591), public clients only
//   POST /api/oauth/token      authorization_code (PKCE S256 required) and refresh_token
//   /.well-known/*             metadata, served from src/server.ts before TanStack
// The atomic code/refresh logic is in SQL (0027: oauth_exchange_code, oauth_rotate_refresh); this
// file validates shapes, hashes secrets (only SHA-256 hex reaches the database) and rate-limits.
// Never logs a code, token, verifier or secret.
import { createHash } from "crypto";
import {
  ACCESS_RE,
  CODE_TTL_MS,
  type AuthorizeRequest,
  type RedirectKind,
  buildRedirect,
  newAuthCode,
  parseAuthorizeParams,
  redirectMatches,
  CODE_RE,
  REFRESH_RE,
  VERIFIER_RE,
  cleanClientName,
  isClientId,
  newAccessToken,
  newClientId,
  newRefreshToken,
  redirectKind,
  wellKnownDocument,
} from "./oauth";
import { clientIp, createRateLimiter, type RateLimiter } from "./rate-limit";

export const sha256Hex = (raw: string) => createHash("sha256").update(raw).digest("hex");

export type RpcResult = { status?: string; expires_at?: string; scopes?: string[] } | null;

export type OAuthDb = {
  /** DCR clients created since `sinceIso`; null when the count failed. */
  countDcrSince: (sinceIso: string | null) => Promise<number | null>;
  /** Removes DCR clients older than `beforeIso` that never completed a connection. */
  cleanupStaleDcr: (beforeIso: string) => Promise<void>;
  insertClient: (row: { id: string; client_name: string; redirect_uris: string[] }) => Promise<boolean>;
  getClient: (id: string) => Promise<{ id: string; client_name: string; redirect_uris: string[] } | null | "error">;
  insertCode: (row: {
    code_hash: string; client_id: string; user_id: string; trip_id: string; scopes: string[];
    redirect_uri: string; code_challenge: string; resource: string | null; expires_at: string;
  }) => Promise<boolean>;
  exchangeCode: (a: {
    _code_hash: string; _client_id: string; _client_secret_hash: string | null; _redirect_uri: string;
    _code_verifier: string; _resource: string | null; _access_hash: string; _refresh_hash: string;
  }) => Promise<RpcResult | "error">;
  rotateRefresh: (a: {
    _refresh_hash: string; _client_id: string; _client_secret_hash: string | null;
    _new_access_hash: string; _new_refresh_hash: string;
  }) => Promise<RpcResult | "error">;
};

// ---------- limits ----------
export const REGISTER_PER_IP_PER_HOUR = 20;
export const REGISTER_GLOBAL_PER_HOUR = 300;
export const DCR_CLIENTS_MAX = 20_000;
export const TOKEN_PER_IP_PER_MINUTE = 60;
export const STALE_DCR_MS = 24 * 3600_000;
const MAX_BODY = 16 * 1024;

export type OAuthDeps = {
  db: () => Promise<OAuthDb>;
  registerLimiter: RateLimiter;
  tokenLimiter: RateLimiter;
  now: () => number;
};

// ---------- responses ----------
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version",
  "access-control-max-age": "86400",
};

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", pragma: "no-cache", ...CORS, ...extra },
  });
}
export const preflight = () => new Response(null, { status: 204, headers: CORS });

/** Every token failure answers the same, so a caller learns nothing about which check failed. */
const invalidGrant = () => json(400, { error: "invalid_grant" });
const tooMany = (retryAfterSec: number) => json(429, { error: "invalid_grant" }, { "retry-after": String(retryAfterSec) });
const unavailable = () => json(503, { error: "temporarily_unavailable" }, { "retry-after": "5" });

// ---------- well-known ----------
export function handleWellKnown(request: Request): Response | null {
  const url = new URL(request.url);
  const doc = wellKnownDocument(url.pathname.replace(/\/+$/, "") || "/", url.origin);
  if (!doc) return null;
  if (request.method === "OPTIONS") return preflight();
  if (request.method !== "GET" && request.method !== "HEAD") return json(405, { error: "method_not_allowed" }, { allow: "GET, OPTIONS" });
  return new Response(JSON.stringify(doc), {
    status: 200,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=300", ...CORS },
  });
}

async function readBody(request: Request): Promise<string | null> {
  const len = Number(request.headers.get("content-length") ?? "0");
  if (len > MAX_BODY) return null;
  const text = await request.text();
  return text.length > MAX_BODY ? null : text;
}

// ---------- dynamic client registration ----------
export async function handleRegister(request: Request, deps: OAuthDeps = defaultDeps): Promise<Response> {
  if (request.method === "OPTIONS") return preflight();
  if (request.method !== "POST") return json(405, { error: "method_not_allowed" }, { allow: "POST, OPTIONS" });
  const rl = deps.registerLimiter.hit(clientIp(request), deps.now());
  if (!rl.ok) return json(429, { error: "too_many_requests" }, { "retry-after": String(rl.retryAfterSec) });

  const bad = (error: string, error_description: string) => json(400, { error, error_description });
  const text = await readBody(request);
  if (text === null) return bad("invalid_client_metadata", "body too large");
  let meta: Record<string, unknown>;
  try {
    const v = JSON.parse(text) as unknown;
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
    meta = v as Record<string, unknown>;
  } catch {
    return bad("invalid_client_metadata", "body must be a JSON object");
  }

  const uris = meta.redirect_uris;
  if (!Array.isArray(uris) || uris.length < 1 || uris.length > 10 || uris.some((u) => typeof u !== "string")) {
    return bad("invalid_redirect_uri", "redirect_uris must list 1-10 URIs");
  }
  if (uris.some((u) => !redirectKind(u))) return bad("invalid_redirect_uri", "redirect_uri is not allowed");
  const grants = meta.grant_types;
  if (grants !== undefined && (!Array.isArray(grants) || !grants.includes("authorization_code") || grants.some((g) => g !== "authorization_code" && g !== "refresh_token"))) {
    return bad("invalid_client_metadata", "grant_types must be authorization_code and refresh_token");
  }
  const rtypes = meta.response_types;
  if (rtypes !== undefined && (!Array.isArray(rtypes) || rtypes.some((r) => r !== "code"))) {
    return bad("invalid_client_metadata", "response_types must be code");
  }

  const db = await deps.db();
  const now = deps.now();
  const [recent, total] = await Promise.all([db.countDcrSince(new Date(now - 3600_000).toISOString()), db.countDcrSince(null)]);
  if (recent === null || total === null) return unavailable();
  if (recent >= REGISTER_GLOBAL_PER_HOUR || total >= DCR_CLIENTS_MAX) return json(429, { error: "too_many_requests" }, { "retry-after": "600" });

  await db.cleanupStaleDcr(new Date(now - STALE_DCR_MS).toISOString());

  const id = newClientId();
  const name = cleanClientName(meta.client_name);
  const redirect_uris = [...new Set(uris as string[])];
  if (!(await db.insertClient({ id, client_name: name, redirect_uris }))) return unavailable();
  return json(201, {
    client_id: id,
    client_id_issued_at: Math.floor(now / 1000),
    client_name: name,
    redirect_uris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: "none",
  });
}

// ---------- token ----------
function parseForm(text: string, contentType: string): Record<string, string> | null {
  const out: Record<string, string> = {};
  if (contentType.includes("application/json")) {
    try {
      const v = JSON.parse(text) as unknown;
      if (!v || typeof v !== "object" || Array.isArray(v)) return null;
      for (const [k, val] of Object.entries(v)) if (typeof val === "string") out[k] = val;
      return out;
    } catch {
      return null;
    }
  }
  const p = new URLSearchParams(text);
  for (const k of new Set(p.keys())) {
    if (p.getAll(k).length > 1) return null; // repeated parameters are invalid (RFC 6749 3.2)
    out[k] = p.get(k) ?? "";
  }
  return out;
}

/** client_secret_basic, if sent: "Basic base64(client_id:secret)". */
function basicAuth(request: Request): { id: string; secret: string } | null | "bad" {
  const h = request.headers.get("authorization");
  if (!h) return null;
  const m = /^Basic ([A-Za-z0-9+/=]+)$/.exec(h.trim());
  if (!m) return "bad";
  try {
    const dec = atob(m[1]);
    const i = dec.indexOf(":");
    if (i < 0) return "bad";
    return { id: decodeURIComponent(dec.slice(0, i)), secret: decodeURIComponent(dec.slice(i + 1)) };
  } catch {
    return "bad";
  }
}

function tokenResponse(access: string, refresh: string, r: NonNullable<RpcResult>, now: number): Response {
  const exp = r.expires_at ? Date.parse(r.expires_at) : NaN;
  return json(200, {
    access_token: access,
    token_type: "Bearer",
    expires_in: Number.isFinite(exp) ? Math.max(0, Math.floor((exp - now) / 1000)) : 30 * 86400,
    refresh_token: refresh,
    scope: Array.isArray(r.scopes) ? r.scopes.join(" ") : "",
  });
}

export async function handleToken(request: Request, deps: OAuthDeps = defaultDeps): Promise<Response> {
  if (request.method === "OPTIONS") return preflight();
  if (request.method !== "POST") return json(405, { error: "method_not_allowed" }, { allow: "POST, OPTIONS" });
  const rl = deps.tokenLimiter.hit(clientIp(request), deps.now());
  if (!rl.ok) return tooMany(rl.retryAfterSec);

  const text = await readBody(request);
  if (text === null) return invalidGrant();
  const f = parseForm(text, request.headers.get("content-type") ?? "");
  if (!f) return invalidGrant();
  const basic = basicAuth(request);
  if (basic === "bad") return invalidGrant();
  if (basic && f.client_id && basic.id !== f.client_id) return invalidGrant();
  const clientId = basic?.id ?? f.client_id;
  const secret = basic?.secret ?? f.client_secret ?? null;
  if (!isClientId(clientId)) return invalidGrant();
  const secretHash = secret ? sha256Hex(secret) : null;

  const access = newAccessToken();
  const refresh = newRefreshToken();
  if (!ACCESS_RE.test(access) || !REFRESH_RE.test(refresh)) return unavailable();
  const db = await deps.db();

  let r: RpcResult | "error";
  if (f.grant_type === "authorization_code") {
    if (!f.code || !CODE_RE.test(f.code) || !f.code_verifier || !VERIFIER_RE.test(f.code_verifier) || !f.redirect_uri || f.redirect_uri.length > 2000) {
      return invalidGrant();
    }
    r = await db.exchangeCode({
      _code_hash: sha256Hex(f.code), _client_id: clientId, _client_secret_hash: secretHash, _redirect_uri: f.redirect_uri,
      _code_verifier: f.code_verifier, _resource: f.resource || null, _access_hash: sha256Hex(access), _refresh_hash: sha256Hex(refresh),
    });
  } else if (f.grant_type === "refresh_token") {
    if (!f.refresh_token || !REFRESH_RE.test(f.refresh_token)) return invalidGrant();
    r = await db.rotateRefresh({
      _refresh_hash: sha256Hex(f.refresh_token), _client_id: clientId, _client_secret_hash: secretHash,
      _new_access_hash: sha256Hex(access), _new_refresh_hash: sha256Hex(refresh),
    });
  } else {
    return invalidGrant();
  }
  // A database failure is not the client's fault: answer "try again", so a refresh in flight does
  // not make the client drop a working connection.
  if (r === "error") return unavailable();
  if (!r || r.status !== "ok") return invalidGrant();
  return tokenResponse(access, refresh, r, deps.now());
}

// ---------- consent (used by the server functions in oauth.functions.ts) ----------
export type ConsentCheck =
  | { kind: "ok"; req: AuthorizeRequest; clientName: string; redirectKind: RedirectKind }
  /** Unknown client or a redirect URI it did not register: show an error, never redirect. */
  | { kind: "fatal" }
  | { kind: "redirect"; url: string }
  | { kind: "unavailable" };

export async function checkConsentRequest(db: OAuthDb, q: Record<string, unknown>, origin: string): Promise<ConsentCheck> {
  const p = parseAuthorizeParams(q, origin);
  if (!p.ok && p.fatal) return { kind: "fatal" };
  const clientId = p.ok ? p.req.clientId : p.clientId;
  const redirectUri = p.ok ? p.req.redirectUri : p.redirectUri;
  const client = await db.getClient(clientId);
  if (client === "error") return { kind: "unavailable" };
  if (!client || !redirectMatches(client.redirect_uris, redirectUri)) return { kind: "fatal" };
  if (!p.ok) return { kind: "redirect", url: buildRedirect(redirectUri, { error: p.error, state: p.state }, origin) };
  return { kind: "ok", req: p.req, clientName: cleanClientName(client.client_name), redirectKind: redirectKind(redirectUri)! };
}

/** Stores a single-use code (SHA-256 only, 60 seconds) and returns the redirect that carries it. */
export async function issueCode(
  db: OAuthDb,
  a: { req: AuthorizeRequest; userId: string; tripId: string; scopes: string[]; origin: string; now: number },
): Promise<string | null> {
  const code = newAuthCode();
  const ok = await db.insertCode({
    code_hash: sha256Hex(code), client_id: a.req.clientId, user_id: a.userId, trip_id: a.tripId, scopes: a.scopes,
    redirect_uri: a.req.redirectUri, code_challenge: a.req.codeChallenge, resource: a.req.resource,
    expires_at: new Date(a.now + CODE_TTL_MS).toISOString(),
  });
  return ok ? buildRedirect(a.req.redirectUri, { code, state: a.req.state }, a.origin) : null;
}

export const denyRedirect = (req: AuthorizeRequest, origin: string) =>
  buildRedirect(req.redirectUri, { error: "access_denied", state: req.state }, origin);

// ---------- production database ----------
async function adminDb(): Promise<OAuthDb> {
  const { supabaseAdmin: a } = await import("@/integrations/supabase/client.server");
  const logFail = (what: string, e: { code?: string } | null) => console.error(`[oauth] ${what} failed code=${e?.code ?? "unknown"}`);
  return {
    async countDcrSince(sinceIso) {
      let q = a.from("oauth_clients").select("id", { count: "exact", head: true }).eq("kind", "dcr");
      if (sinceIso) q = q.gte("created_at", sinceIso);
      const { count, error } = await q;
      if (error) { logFail("count_clients", error); return null; }
      return count ?? 0;
    },
    async cleanupStaleDcr(beforeIso) {
      const { data: old, error } = await a.from("oauth_clients").select("id").eq("kind", "dcr").lt("created_at", beforeIso).order("created_at").limit(100);
      if (error || !old?.length) return;
      const ids = old.map((c) => c.id);
      const { data: used, error: uErr } = await a.from("api_tokens").select("oauth_client_id").in("oauth_client_id", ids);
      if (uErr) return;
      const keep = new Set((used ?? []).map((t) => t.oauth_client_id));
      const stale = ids.filter((id) => !keep.has(id));
      if (stale.length) {
        const { error: dErr } = await a.from("oauth_clients").delete().in("id", stale).eq("kind", "dcr").lt("created_at", beforeIso);
        if (dErr) logFail("cleanup_clients", dErr);
      }
    },
    async insertClient(row) {
      const { error } = await a.from("oauth_clients").insert({ ...row, kind: "dcr" });
      if (error) logFail("insert_client", error);
      return !error;
    },
    async getClient(id) {
      const { data, error } = await a.from("oauth_clients").select("id,client_name,redirect_uris").eq("id", id).maybeSingle();
      if (error) { logFail("get_client", error); return "error"; }
      return data;
    },
    async insertCode(row) {
      const { error } = await a.from("oauth_codes").insert(row);
      if (error) logFail("insert_code", error);
      return !error;
    },
    async exchangeCode(args) {
      const { data, error } = await a.rpc("oauth_exchange_code", args as never);
      if (error) { logFail("exchange_code", error); return "error"; }
      return data as RpcResult;
    },
    async rotateRefresh(args) {
      const { data, error } = await a.rpc("oauth_rotate_refresh", args as never);
      if (error) { logFail("rotate_refresh", error); return "error"; }
      return data as RpcResult;
    },
  };
}

export { adminDb };

export const defaultDeps: OAuthDeps = {
  db: adminDb,
  registerLimiter: createRateLimiter(REGISTER_PER_IP_PER_HOUR, 3600_000),
  tokenLimiter: createRateLimiter(TOKEN_PER_IP_PER_MINUTE, 60_000),
  now: () => Date.now(),
};
