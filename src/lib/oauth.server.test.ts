// @ts-nocheck -- run with `bun test`
// End-to-end OAuth flow against an in-memory database that follows the rules of the 0027 SQL
// functions (which have their own PostgreSQL tests in drizzle/pending/tests/oauth-0027).
import { describe, expect, test, spyOn } from "bun:test";
import { createHash } from "crypto";
import { REGISTER_PER_IP_PER_HOUR, TOKEN_PER_IP_PER_MINUTE, checkConsentRequest, denyRedirect, handleRegister, handleToken, handleWellKnown, issueCode, sha256Hex } from "./oauth.server";
import { consentScopes, DEFAULT_CONSENT } from "./oauth";
import { createRateLimiter } from "./rate-limit";
import { handleMcp } from "./mcp.server";

const O = "https://travelway.lovable.app";
const CLAUDE_CB = "https://claude.ai/api/mcp/auth_callback";
const TRIP = "11111111-1111-4111-8111-111111111111";
const USER = "22222222-2222-4222-8222-222222222222";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const CHALLENGE = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"; // RFC 7636 appendix B
const s256 = (v) => createHash("sha256").update(v).digest("base64url");

function fakeDb(clock) {
  const st = { clients: new Map(), codes: new Map(), tokens: new Map(), retired: new Map(), trips: new Map([[TRIP, new Set([USER])]]), fail: false, cleanups: [], seq: 0 };
  const live = (t) => !t.revoked && t.expires > clock.now;
  const access = (trip, user) => st.trips.get(trip)?.has(user);
  const db = {
    async countDcrSince(since) { if (st.fail) return null; return [...st.clients.values()].filter((c) => !since || c.created >= Date.parse(since)).length; },
    async cleanupStaleDcr(before) {
      st.cleanups.push(before);
      for (const [id, c] of st.clients) if (c.created < Date.parse(before) && ![...st.tokens.values()].some((t) => t.client === id)) st.clients.delete(id);
    },
    async insertClient(row) { if (st.fail) return false; st.clients.set(row.id, { ...row, created: clock.now }); return true; },
    async getClient(id) { if (st.fail) return "error"; const c = st.clients.get(id); return c ? { id, client_name: c.client_name, redirect_uris: c.redirect_uris } : null; },
    async insertCode(row) { if (st.fail) return false; st.codes.set(row.code_hash, { ...row, expires: Date.parse(row.expires_at), used: false, token: null }); return true; },
    async exchangeCode(a) {
      if (st.fail) return "error";
      const c = st.codes.get(a._code_hash);
      if (!c) return { status: "invalid_grant" };
      if (c.used) { if (c.token) st.tokens.get(c.token).revoked = true; return { status: "invalid_grant" }; }
      c.used = true;
      if (c.expires <= clock.now || c.client_id !== a._client_id || c.redirect_uri !== a._redirect_uri || (c.resource && c.resource !== a._resource) || s256(a._code_verifier) !== c.code_challenge) return { status: "invalid_grant" };
      if (!access(c.trip_id, c.user_id)) return { status: "invalid_grant" };
      const id = `tok${++st.seq}`;
      st.tokens.set(id, { hash: a._access_hash, refresh: a._refresh_hash, client: c.client_id, scopes: c.scopes, trip: c.trip_id, user: c.user_id, expires: clock.now + 30 * 86400e3, rexp: clock.now + 90 * 86400e3, revoked: false });
      c.token = id;
      return { status: "ok", scopes: c.scopes, expires_at: new Date(clock.now + 30 * 86400e3).toISOString() };
    },
    async rotateRefresh(a) {
      if (st.fail) return "error";
      const [id, t] = [...st.tokens.entries()].find(([, t]) => t.refresh === a._refresh_hash) ?? [];
      if (!t) {
        const r = st.retired.get(a._refresh_hash);
        if (r && r.at < clock.now - 60e3) st.tokens.get(r.token).revoked = true;
        return { status: "invalid_grant" };
      }
      if (t.revoked || t.rexp <= clock.now) return { status: "invalid_grant" };
      if (t.client !== a._client_id) { t.revoked = true; return { status: "invalid_grant" }; }
      st.retired.set(a._refresh_hash, { token: id, at: clock.now });
      Object.assign(t, { hash: a._new_access_hash, refresh: a._new_refresh_hash, expires: clock.now + 30 * 86400e3 });
      return { status: "ok", scopes: t.scopes, expires_at: new Date(t.expires).toISOString() };
    },
  };
  const checkToken = async (raw) => {
    const t = [...st.tokens.values()].find((t) => t.hash === sha256Hex(raw));
    return t && live(t) && access(t.trip, t.user) ? { ok: true, scopes: t.scopes } : { ok: false, reason: "unauthorized" };
  };
  return { st, db, checkToken };
}

function setup() {
  const clock = { now: Date.parse("2026-12-19T10:00:00Z") };
  const f = fakeDb(clock);
  const deps = { db: async () => f.db, registerLimiter: createRateLimiter(REGISTER_PER_IP_PER_HOUR, 3600e3), tokenLimiter: createRateLimiter(TOKEN_PER_IP_PER_MINUTE, 60e3), now: () => clock.now };
  const mcpDeps = { checkToken: f.checkToken, dispatch: async () => new Response("{}") };
  return { clock, ...f, deps, mcpDeps };
}

const post = (path, body, { form = false, ip = "1.2.3.4", headers = {} } = {}) =>
  new Request(`${O}${path}`, {
    method: "POST",
    headers: { "content-type": form ? "application/x-www-form-urlencoded" : "application/json", "cf-connecting-ip": ip, ...headers },
    body: form ? new URLSearchParams(body).toString() : typeof body === "string" ? body : JSON.stringify(body),
  });

async function register(s, redirect_uris = [CLAUDE_CB], opts) {
  const res = await handleRegister(post("/api/oauth/register", { client_name: "Claude", redirect_uris, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }, opts), s.deps);
  return { res, body: await res.json() };
}

const params = (client_id, extra = {}) => ({ response_type: "code", client_id, redirect_uri: CLAUDE_CB, code_challenge: CHALLENGE, code_challenge_method: "S256", state: "st-1", resource: `${O}/api/mcp`, ...extra });

async function authorize(s, client_id, extra = {}, scopes = consentScopes(DEFAULT_CONSENT)) {
  const c = await checkConsentRequest(s.db, params(client_id, extra), O);
  expect(c.kind).toBe("ok");
  const url = new URL(await issueCode(s.db, { req: c.req, userId: USER, tripId: TRIP, scopes, origin: O, now: s.clock.now }));
  return url;
}

const tokenReq = (s, body, opts) => handleToken(post("/api/oauth/token", body, { form: true, ...opts }), s.deps);
const exchange = (s, client_id, code, extra = {}) =>
  tokenReq(s, { grant_type: "authorization_code", code, client_id, redirect_uri: CLAUDE_CB, code_verifier: VERIFIER, resource: `${O}/api/mcp`, ...extra });
const refreshReq = (s, client_id, refresh_token) => tokenReq(s, { grant_type: "refresh_token", refresh_token, client_id });
const mcp = (s, token) =>
  handleMcp(new Request(`${O}/api/mcp`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }), s.mcpDeps);

async function connect(s) {
  const { body: client } = await register(s);
  const url = await authorize(s, client.client_id);
  const res = await exchange(s, client.client_id, url.searchParams.get("code"));
  expect(res.status).toBe(200);
  return { client, tokens: await res.json() };
}

describe("full flow: register, authorize, token, mcp, refresh", () => {
  test("happy path", async () => {
    const s = setup();
    // 1. discovery: /api/mcp without a token points at the resource metadata
    const r401 = await mcp(s, null);
    expect(r401.status).toBe(401);
    expect(r401.headers.get("www-authenticate")).toBe(`Bearer realm="travelway", resource_metadata="${O}/.well-known/oauth-protected-resource/api/mcp"`);
    const prm = await handleWellKnown(new Request(`${O}/.well-known/oauth-protected-resource/api/mcp`)).json();
    expect(prm.authorization_servers).toEqual([O]);
    const as = await handleWellKnown(new Request(`${O}/.well-known/oauth-authorization-server`)).json();
    expect(as.registration_endpoint).toBe(`${O}/api/oauth/register`);

    // 2. register
    const { res, body: client } = await register(s);
    expect(res.status).toBe(201);
    expect(client).toMatchObject({ client_name: "Claude", redirect_uris: [CLAUDE_CB], token_endpoint_auth_method: "none" });
    expect(client.client_secret).toBeUndefined();

    // 3. consent -> code (stored as a hash only, 60 seconds)
    const url = await authorize(s, client.client_id);
    expect(url.origin + url.pathname).toBe(CLAUDE_CB);
    expect(url.searchParams.get("state")).toBe("st-1");
    expect(url.searchParams.get("iss")).toBe(O);
    const code = url.searchParams.get("code");
    expect(code).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stored = [...s.st.codes.values()][0];
    expect(s.st.codes.has(sha256Hex(code))).toBe(true);
    expect(JSON.stringify([...s.st.codes.entries()])).not.toContain(code);
    expect(stored.expires - s.clock.now).toBe(60_000);

    // 4. token
    const tr = await exchange(s, client.client_id, code);
    expect(tr.status).toBe(200);
    expect(tr.headers.get("cache-control")).toBe("no-store");
    const t = await tr.json();
    expect(t).toMatchObject({ token_type: "Bearer", expires_in: 30 * 86400, scope: "read propose_day propose_itinerary propose_checklist propose_expenses" });
    expect(t.access_token).toMatch(/^twpat_[A-Za-z0-9_-]{43}$/);
    expect(t.refresh_token).toMatch(/^twrt_[A-Za-z0-9_-]{43}$/);
    const tok = [...s.st.tokens.values()][0];
    expect(tok.hash).toBe(sha256Hex(t.access_token));
    expect(JSON.stringify([...s.st.tokens.values()])).not.toContain(t.access_token);

    // 5. mcp with the OAuth access token
    expect((await mcp(s, t.access_token)).status).toBe(200);

    // 6. refresh: new pair, old access stops, same connection row
    const rr = await refreshReq(s, client.client_id, t.refresh_token);
    expect(rr.status).toBe(200);
    const t2 = await rr.json();
    expect(t2.access_token).not.toBe(t.access_token);
    expect(t2.refresh_token).not.toBe(t.refresh_token);
    expect(s.st.tokens.size).toBe(1);
    expect((await mcp(s, t.access_token)).status).toBe(401);
    expect((await mcp(s, t2.access_token)).status).toBe(200);
  });

  test("chosen scopes are what the token gets", async () => {
    const s = setup();
    const { body: client } = await register(s);
    const url = await authorize(s, client.client_id, {}, consentScopes({ itinerary: false, checklist: true, expenses: false, documents: false }));
    const t = await (await exchange(s, client.client_id, url.searchParams.get("code"))).json();
    expect(t.scope).toBe("read propose_checklist");
  });

  test("ChatGPT stable callback and resource", async () => {
    const s = setup();
    const cb = "https://chatgpt.com/connector_platform_oauth_redirect";
    const { body: client } = await register(s, [cb]);
    const url = await authorize(s, client.client_id, { redirect_uri: cb });
    const res = await exchange(s, client.client_id, url.searchParams.get("code"), { redirect_uri: cb });
    expect(res.status).toBe(200);
  });
});

describe("failures", () => {
  const uniform = async (res) => { expect(res.status).toBe(400); expect(await res.json()).toEqual({ error: "invalid_grant" }); };

  test("wrong PKCE verifier fails, and burns the code", async () => {
    const s = setup();
    const { body: client } = await register(s);
    const code = (await authorize(s, client.client_id)).searchParams.get("code");
    await uniform(await exchange(s, client.client_id, code, { code_verifier: "x".repeat(43) }));
    await uniform(await exchange(s, client.client_id, code));
    expect(s.st.tokens.size).toBe(0);
  });

  test("code used twice: second fails and revokes the connection it created", async () => {
    const s = setup();
    const { body: client } = await register(s);
    const code = (await authorize(s, client.client_id)).searchParams.get("code");
    const t = await (await exchange(s, client.client_id, code)).json();
    expect((await mcp(s, t.access_token)).status).toBe(200);
    await uniform(await exchange(s, client.client_id, code));
    expect((await mcp(s, t.access_token)).status).toBe(401);
  });

  test("expired code (after 60 seconds)", async () => {
    const s = setup();
    const { body: client } = await register(s);
    const code = (await authorize(s, client.client_id)).searchParams.get("code");
    s.clock.now += 60_001;
    await uniform(await exchange(s, client.client_id, code));
  });

  test("wrong redirect_uri, client or resource at the token endpoint", async () => {
    const s = setup();
    const { body: client } = await register(s);
    const { body: other } = await register(s);
    for (const extra of [{ redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect" }, { client_id: other.client_id }, { resource: "https://evil.com/api/mcp" }]) {
      const code = (await authorize(s, client.client_id)).searchParams.get("code");
      await uniform(await exchange(s, client.client_id, code, extra));
    }
  });

  test("redirect not on the list: registration refused", async () => {
    const s = setup();
    for (const uris of [["https://evil.com/cb"], [CLAUDE_CB, "https://evil.com/cb"], ["https://claude.com/api/mcp/auth_callback"], [], "x"]) {
      const { res, body } = await register(s, uris);
      expect(res.status).toBe(400);
      expect(body.error).toBe("invalid_redirect_uri");
    }
    expect(s.st.clients.size).toBe(0);
  });

  test("redirect the client did not register: fatal, never redirected", async () => {
    const s = setup();
    const { body: client } = await register(s);
    for (const p of [params(client.client_id, { redirect_uri: "https://chatgpt.com/connector_platform_oauth_redirect" }), params(client.client_id, { redirect_uri: "https://evil.com/cb" }), params("z".repeat(32))]) {
      expect(await checkConsentRequest(s.db, p, O)).toEqual({ kind: "fatal" });
    }
  });

  test("other bad parameters go back to the registered redirect with the error", async () => {
    const s = setup();
    const { body: client } = await register(s);
    const c = await checkConsentRequest(s.db, params(client.client_id, { code_challenge_method: "plain" }), O);
    expect(c.kind).toBe("redirect");
    const u = new URL(c.url);
    expect(u.searchParams.get("error")).toBe("invalid_request");
    expect(u.searchParams.get("state")).toBe("st-1");
    expect(u.searchParams.has("code")).toBe(false);
  });

  test("deny: access_denied with state and iss", async () => {
    const s = setup();
    const { body: client } = await register(s);
    const c = await checkConsentRequest(s.db, params(client.client_id), O);
    const u = new URL(denyRedirect(c.req, O));
    expect([u.searchParams.get("error"), u.searchParams.get("state"), u.searchParams.get("iss")]).toEqual(["access_denied", "st-1", O]);
  });

  test("refresh reused within 60 seconds only fails; after that it revokes the connection", async () => {
    const s = setup();
    const { client, tokens: t } = await connect(s);
    const t2 = await (await refreshReq(s, client.client_id, t.refresh_token)).json();
    await uniform(await refreshReq(s, client.client_id, t.refresh_token));
    expect((await mcp(s, t2.access_token)).status).toBe(200);
    s.clock.now += 61_000;
    await uniform(await refreshReq(s, client.client_id, t.refresh_token));
    expect((await mcp(s, t2.access_token)).status).toBe(401);
    await uniform(await refreshReq(s, client.client_id, t2.refresh_token));
  });

  test("refresh from another client revokes", async () => {
    const s = setup();
    const { tokens: t } = await connect(s);
    const { body: other } = await register(s);
    await uniform(await refreshReq(s, other.client_id, t.refresh_token));
    expect((await mcp(s, t.access_token)).status).toBe(401);
  });

  test("disconnect: revoked connection stops /api/mcp and refresh", async () => {
    const s = setup();
    const { client, tokens: t } = await connect(s);
    [...s.st.tokens.values()][0].revoked = true; // what revokeApiToken does in the app
    expect((await mcp(s, t.access_token)).status).toBe(401);
    await uniform(await refreshReq(s, client.client_id, t.refresh_token));
  });

  test("user lost access to the trip: token stops working", async () => {
    const s = setup();
    const { tokens: t } = await connect(s);
    s.st.trips.get(TRIP).delete(USER);
    expect((await mcp(s, t.access_token)).status).toBe(401);
  });

  test("every malformed token request answers the same invalid_grant", async () => {
    const s = setup();
    const { body: client } = await register(s);
    const cases = [
      { grant_type: "password", username: "a", password: "b", client_id: client.client_id },
      { grant_type: "client_credentials", client_id: client.client_id },
      { grant_type: "authorization_code", client_id: client.client_id },
      { grant_type: "authorization_code", code: "short", client_id: client.client_id, redirect_uri: CLAUDE_CB, code_verifier: VERIFIER },
      { grant_type: "authorization_code", code: "A".repeat(43), client_id: "bad", redirect_uri: CLAUDE_CB, code_verifier: VERIFIER },
      { grant_type: "authorization_code", code: "A".repeat(43), client_id: client.client_id, redirect_uri: CLAUDE_CB, code_verifier: "short" },
      { grant_type: "refresh_token", refresh_token: "twpat_" + "A".repeat(43), client_id: client.client_id },
      { grant_type: "refresh_token", refresh_token: "twrt_" + "A".repeat(43), client_id: client.client_id },
      {},
    ];
    for (const c of cases) await uniform(await tokenReq(s, c));
    await uniform(await handleToken(post("/api/oauth/token", "grant_type=refresh_token&grant_type=authorization_code", { form: true }), s.deps));
    await uniform(await handleToken(post("/api/oauth/token", "{bad", {}), s.deps));
  });

  test("database failure: 503 (try again), never a false invalid_grant", async () => {
    const s = setup();
    const { client, tokens: t } = await connect(s);
    s.st.fail = true;
    const res = await refreshReq(s, client.client_id, t.refresh_token);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "temporarily_unavailable" });
  });

  test("nothing secret is logged", async () => {
    const s = setup();
    const spy = spyOn(console, "error");
    const { client, tokens: t } = await connect(s);
    s.st.fail = true;
    await refreshReq(s, client.client_id, t.refresh_token);
    const logged = JSON.stringify(spy.mock.calls);
    for (const secret of [t.access_token, t.refresh_token, VERIFIER]) expect(logged).not.toContain(secret);
    spy.mockRestore();
  });
});

describe("limits and cleanup", () => {
  test("registration: limited per IP per hour", async () => {
    const s = setup();
    for (let i = 0; i < REGISTER_PER_IP_PER_HOUR; i++) expect((await register(s)).res.status).toBe(201);
    const r = await register(s);
    expect(r.res.status).toBe(429);
    expect(r.res.headers.get("retry-after")).toBeTruthy();
    expect((await register(s, [CLAUDE_CB], { ip: "5.6.7.8" })).res.status).toBe(201);
  });

  test("registration: global cap per hour, counted in the database", async () => {
    const s = setup();
    for (let i = 0; i < 300; i++) s.st.clients.set(`seed${i}`.padEnd(16, "x"), { client_name: "x", redirect_uris: [CLAUDE_CB], created: s.clock.now });
    expect((await register(s, [CLAUDE_CB], { ip: "9.9.9.9" })).res.status).toBe(429);
  });

  test("registration fails closed when the count fails", async () => {
    const s = setup();
    s.st.fail = true;
    expect((await register(s)).res.status).toBe(503);
  });

  test("clients that never connected are removed after 24 hours; connected ones stay", async () => {
    const s = setup();
    const { body: idle } = await register(s);
    const { client: used } = await connect(s);
    s.clock.now += 24 * 3600e3 + 1;
    await register(s, [CLAUDE_CB], { ip: "7.7.7.7" });
    expect(s.st.clients.has(idle.client_id)).toBe(false);
    expect(s.st.clients.has(used.client_id)).toBe(true);
    expect(s.st.cleanups.at(-1)).toBe(new Date(s.clock.now - 24 * 3600e3).toISOString());
  });

  test("token endpoint: limited per IP per minute", async () => {
    const s = setup();
    for (let i = 0; i < TOKEN_PER_IP_PER_MINUTE; i++) expect((await tokenReq(s, {})).status).toBe(400);
    const r = await tokenReq(s, {});
    expect(r.status).toBe(429);
    expect(await r.json()).toEqual({ error: "invalid_grant" });
  });

  test("methods and CORS preflight", async () => {
    const s = setup();
    expect((await handleToken(new Request(`${O}/api/oauth/token`), s.deps)).status).toBe(405);
    const pre = await handleRegister(new Request(`${O}/api/oauth/register`, { method: "OPTIONS" }), s.deps);
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-origin")).toBe("*");
  });
});
