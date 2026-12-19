// @ts-nocheck -- run with `bun test`
import { describe, expect, test } from "bun:test";
import {
  authorizationServerMetadata,
  buildRedirect,
  cleanClientName,
  consentScopes,
  DEFAULT_CONSENT,
  newAccessToken,
  newRefreshToken,
  parseAuthorizeParams,
  protectedResourceMetadata,
  queryToParams,
  randomToken,
  redirectKind,
  redirectMatches,
  wellKnownDocument,
} from "./oauth";
import { isConsentUrl, parsePendingOAuth, PENDING_OAUTH_TTL_MS } from "./pending-oauth";
import { createRateLimiter } from "./rate-limit";
import { isGateExemptPath } from "./legal";

const O = "https://travelway.lovable.app";
const CH = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM";
const base = { response_type: "code", client_id: "c".repeat(32), redirect_uri: "https://claude.ai/api/mcp/auth_callback", code_challenge: CH, code_challenge_method: "S256", state: "s1" };

describe("redirect allowlist", () => {
  test("documented production callbacks", () => {
    expect(redirectKind("https://claude.ai/api/mcp/auth_callback")).toBe("claude");
    expect(redirectKind("https://chatgpt.com/connector_platform_oauth_redirect")).toBe("chatgpt");
    expect(redirectKind("https://chatgpt.com/connector/oauth/abc_123-X")).toBe("chatgpt");
  });
  test("loopback only on localhost/127.0.0.1 over http", () => {
    expect(redirectKind("http://localhost:3118/callback")).toBe("loopback");
    expect(redirectKind("http://127.0.0.1/callback")).toBe("loopback");
    expect(redirectKind("http://localhost:99999/callback")).toBe(null);
  });
  test("everything else is refused", () => {
    for (const u of [
      "https://claude.ai/api/mcp/auth_callback/", "https://claude.ai/api/mcp/auth_callback?x=1", "https://claude.ai/api/mcp/auth_callback#f",
      "http://claude.ai/api/mcp/auth_callback", "https://claude.ai.evil.com/api/mcp/auth_callback", "https://evil.com/cb",
      "https://chatgpt.com/connector/oauth/../../x", "https://chatgpt.com/connector/oauth/", "https://claude.com/api/mcp/auth_callback",
      "http://localhost.evil.com/cb", "http://localhost@evil.com/cb", "https://localhost/cb", "javascript:alert(1)", "", null, 5,
    ]) expect(redirectKind(u)).toBe(null);
  });
  test("requested must be registered exactly; loopback ignores the port only", () => {
    const reg = ["https://claude.ai/api/mcp/auth_callback", "http://localhost/callback"];
    expect(redirectMatches(reg, "https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(redirectMatches(reg, "http://localhost:5555/callback")).toBe(true);
    expect(redirectMatches(reg, "http://localhost:5555/other")).toBe(false);
    expect(redirectMatches(reg, "http://127.0.0.1:5555/callback")).toBe(false);
    expect(redirectMatches(reg, "https://chatgpt.com/connector_platform_oauth_redirect")).toBe(false);
  });
});

describe("authorize parameters", () => {
  test("valid request", () => {
    const p = parseAuthorizeParams(base, O);
    expect(p).toEqual({ ok: true, req: { clientId: base.client_id, redirectUri: base.redirect_uri, codeChallenge: CH, state: "s1", resource: null } });
  });
  test("bad client or redirect is fatal (never redirected)", () => {
    expect(parseAuthorizeParams({ ...base, client_id: "x" }, O)).toEqual({ ok: false, fatal: true });
    expect(parseAuthorizeParams({ ...base, redirect_uri: "https://evil.com/cb" }, O)).toEqual({ ok: false, fatal: true });
    expect(parseAuthorizeParams({ ...base, redirect_uri: undefined }, O)).toEqual({ ok: false, fatal: true });
  });
  test("PKCE S256 required", () => {
    for (const q of [{ code_challenge_method: "plain" }, { code_challenge_method: undefined }, { code_challenge: undefined }, { code_challenge: "short" }]) {
      expect(parseAuthorizeParams({ ...base, ...q }, O)).toMatchObject({ ok: false, fatal: false, error: "invalid_request" });
    }
  });
  test("response_type and resource", () => {
    expect(parseAuthorizeParams({ ...base, response_type: "token" }, O)).toMatchObject({ fatal: false, error: "unsupported_response_type" });
    expect(parseAuthorizeParams({ ...base, resource: "https://evil.com/api/mcp" }, O)).toMatchObject({ fatal: false, error: "invalid_target" });
    expect(parseAuthorizeParams({ ...base, resource: `${O}/api/mcp` }, O)).toMatchObject({ ok: true, req: { resource: `${O}/api/mcp` } });
  });
  test("repeated or oversized query parameters are refused", () => {
    expect(queryToParams("?a=1&a=2")).toBe(null);
    expect(queryToParams(`?a=${"x".repeat(2001)}`)).toBe(null);
    expect(queryToParams("?state=007&x=")).toEqual({ state: "007", x: "" });
  });
  test("redirect carries iss (RFC 9207) and keeps the state verbatim", () => {
    const u = new URL(buildRedirect(base.redirect_uri, { code: "abc", state: "a b&c" }, O));
    expect(u.searchParams.get("iss")).toBe(O);
    expect(u.searchParams.get("state")).toBe("a b&c");
    expect(u.origin + u.pathname).toBe(base.redirect_uri);
  });
});

describe("scopes, metadata, secrets", () => {
  test("consent defaults: read + itinerary + checklist + expenses, documents off", () => {
    expect(consentScopes(DEFAULT_CONSENT)).toEqual(["read", "propose_day", "propose_itinerary", "propose_checklist", "propose_expenses"]);
    expect(consentScopes({ itinerary: false, checklist: false, expenses: false, documents: true })).toEqual(["read", "upload_documents"]);
  });
  test("metadata documents", () => {
    expect(protectedResourceMetadata(O)).toMatchObject({ resource: `${O}/api/mcp`, authorization_servers: [O] });
    const as = authorizationServerMetadata(O);
    expect(as).toMatchObject({
      issuer: O, authorization_endpoint: `${O}/oauth/authorize`, token_endpoint: `${O}/api/oauth/token`, registration_endpoint: `${O}/api/oauth/register`,
      code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: ["none"], authorization_response_iss_parameter_supported: true,
    });
    expect(as.client_id_metadata_document_supported).toBeUndefined();
    expect(wellKnownDocument("/.well-known/oauth-protected-resource/api/mcp", O)).toEqual(protectedResourceMetadata(O));
    expect(wellKnownDocument("/.well-known/oauth-protected-resource", O)).toEqual(protectedResourceMetadata(O));
    expect(wellKnownDocument("/.well-known/openid-configuration", O)).toBe(null);
  });
  test("tokens: 32 random bytes, twpat_ access accepted by the existing token format", () => {
    expect(randomToken()).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(newAccessToken()).toMatch(/^twpat_[A-Za-z0-9_-]{43}$/);
    expect(newRefreshToken()).toMatch(/^twrt_[A-Za-z0-9_-]{43}$/);
    const seen = new Set(Array.from({ length: 500 }, () => randomToken()));
    expect(seen.size).toBe(500);
  });
  test("client names are cleaned for display", () => {
    expect(cleanClientName("  Claude\u202e  ")).toBe("Claude");
    expect(cleanClientName("")).toBe("AI client");
    expect(cleanClientName(42)).toBe("AI client");
    expect(cleanClientName("x".repeat(200)).length).toBe(60);
  });
});

describe("pending consent after sign-in", () => {
  test("only same-site /oauth/authorize URLs", () => {
    expect(isConsentUrl("/oauth/authorize?client_id=x")).toBe(true);
    for (const u of ["https://evil.com/oauth/authorize?x", "//evil.com/oauth/authorize?x", "/oauth/authorize", "/oauth/authorize?x#y", "/oauth/authorize?\\evil", "/join/x?y"]) {
      expect(isConsentUrl(u)).toBe(false);
    }
  });
  test("expires after ten minutes", () => {
    const raw = JSON.stringify({ url: "/oauth/authorize?a=1", ts: 1000 });
    expect(parsePendingOAuth(raw, 1000 + PENDING_OAUTH_TTL_MS)).toBe("/oauth/authorize?a=1");
    expect(parsePendingOAuth(raw, 1001 + PENDING_OAUTH_TTL_MS)).toBe(null);
    expect(parsePendingOAuth("{bad", 0)).toBe(null);
  });
  test("consent page renders outside the app gate", () => {
    expect(isGateExemptPath("/oauth/authorize")).toBe(true);
    expect(isGateExemptPath("/oauth/other")).toBe(false);
  });
});

describe("rate limiter", () => {
  test("fixed window per key", () => {
    const rl = createRateLimiter(2, 1000);
    expect(rl.hit("a", 0).ok).toBe(true);
    expect(rl.hit("a", 1).ok).toBe(true);
    expect(rl.hit("a", 2)).toEqual({ ok: false, retryAfterSec: 1 });
    expect(rl.hit("b", 2).ok).toBe(true);
    expect(rl.hit("a", 1000).ok).toBe(true);
  });
  test("bounded memory", () => {
    const rl = createRateLimiter(1, 1000, 3);
    for (const k of ["a", "b", "c", "d", "e"]) rl.hit(k, 0);
    expect(rl.hit("e", 0).ok).toBe(false);
  });
});
