// @ts-ignore -- uses the project's existing bun test runner.
import { afterEach, describe, expect, it } from "bun:test";
import {
  GOOGLE_QUOTA_GLOBAL_LIMIT,
  GOOGLE_QUOTA_LIMITS,
  GOOGLE_QUOTA_MAX_UNITS,
  QUOTA_EXCEEDED,
  QUOTA_MESSAGES,
  isQuotaExceeded,
  quotaAllowed,
  quotaArgs,
  reserveGoogleQuota,
  type QuotaRpcArgs,
} from "./google-quota";
import { searchBusiness } from "./place-identity.server";

const USER = "bbbbbbbb-0000-4000-8000-00000000000b";
const TRIP = "11111111-1111-4111-8111-111111111111";

describe("limits (plan, step 2)", () => {
  it("per-user daily limits and the global limit", () => {
    expect(GOOGLE_QUOTA_LIMITS).toEqual({
      autocomplete: 300,
      details: 60,
      photo: 60,
      destination: 20,
      nearby: 30,
      identity: 100,
      media: 80,
      discover: 24,
      discover_photo: 120,
    });
    expect(GOOGLE_QUOTA_GLOBAL_LIMIT).toBe(3000);
  });

  it("every reservation the server functions make fits the SQL range and its own limit", () => {
    // destination: 2 searches + 2 photos; discover: 1 details + 3 searches; media: details + photo.
    const largest = { destination: 4, discover: 4, media: 2 } as const;
    for (const [kind, units] of Object.entries(largest)) {
      expect(units).toBeLessThanOrEqual(GOOGLE_QUOTA_MAX_UNITS);
      expect(quotaArgs(USER, kind as keyof typeof largest, units)).not.toBeNull();
    }
    expect(GOOGLE_QUOTA_MAX_UNITS).toBe(10);
  });
});

describe("quotaArgs", () => {
  it("builds the RPC arguments with the kind's limit and the global limit", () => {
    expect(quotaArgs(USER, "details", 1)).toEqual({
      _user: USER,
      _kind: "details",
      _units: 1,
      _user_limit: 60,
      _global_limit: 3000,
    });
  });

  it("rejects reservations SQL would refuse, so nothing is asked", () => {
    expect(quotaArgs(USER, "details", 0)).toBeNull();
    expect(quotaArgs(USER, "details", -1)).toBeNull();
    expect(quotaArgs(USER, "details", 1.5)).toBeNull();
    expect(quotaArgs(USER, "details", 11)).toBeNull();
    expect(quotaArgs("", "details", 1)).toBeNull();
    expect(quotaArgs(USER, "unknown" as never, 1)).toBeNull();
  });
});

describe("quotaAllowed", () => {
  it("only an explicit ok without an error allows Google", () => {
    expect(quotaAllowed({ data: "ok", error: null })).toBe(true);
    for (const data of ["user_limit", "global_limit", "invalid", null, undefined, true]) {
      expect(quotaAllowed({ data, error: null })).toBe(false);
    }
    expect(quotaAllowed({ data: "ok", error: { message: "boom" } })).toBe(false);
    expect(quotaAllowed(null)).toBe(false);
  });
});

describe("reserveGoogleQuota (fail closed)", () => {
  it("passes the arguments and allows on ok", async () => {
    const calls: QuotaRpcArgs[] = [];
    const ok = await reserveGoogleQuota(async (a) => (calls.push(a), { data: "ok", error: null }), USER, "destination", 4);
    expect(ok).toBe(true);
    expect(calls).toEqual([{ _user: USER, _kind: "destination", _units: 4, _user_limit: 20, _global_limit: 3000 }]);
  });

  it("refuses on a limit answer, an RPC error or a thrown error", async () => {
    for (const data of ["user_limit", "global_limit", "invalid"]) {
      expect(await reserveGoogleQuota(async () => ({ data, error: null }), USER, "photo", 1)).toBe(false);
    }
    expect(await reserveGoogleQuota(async () => ({ data: null, error: { code: "PGRST202" } }), USER, "photo", 1)).toBe(false);
    expect(
      await reserveGoogleQuota(async () => {
        throw new Error("network");
      }, USER, "photo", 1),
    ).toBe(false);
  });

  it("an impossible reservation never reaches the RPC", async () => {
    let called = false;
    const ok = await reserveGoogleQuota(async () => ((called = true), { data: "ok", error: null }), USER, "media", 11);
    expect(ok).toBe(false);
    expect(called).toBe(false);
  });
});

describe("soft quota response", () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it("isQuotaExceeded reads only the quota error", () => {
    expect(isQuotaExceeded({ error: QUOTA_EXCEEDED })).toBe(true);
    expect(isQuotaExceeded({ error: "upstream_error" })).toBe(false);
    expect(isQuotaExceeded({})).toBe(false);
    expect(isQuotaExceeded(null)).toBe(false);
  });

  it("a refused reservation stops the identity search before Google, in the usual shape", async () => {
    let fetched = false;
    globalThis.fetch = (async () => {
      fetched = true;
      throw new Error("must not be called");
    }) as unknown as typeof fetch;
    const result = await searchBusiness(
      { tripId: TRIP, name: "Kuma Kafe", latitude: 34.665, longitude: 135.43 },
      { key: "test-key" },
      async () => false,
    );
    expect(fetched).toBe(false);
    expect(result).toEqual({ status: "api_failure", candidates: [], proposed: null, requests: 0, error: QUOTA_EXCEEDED });
  });

  it("no pin: nothing is reserved and nothing is fetched", async () => {
    let reserved = false;
    const result = await searchBusiness({ tripId: TRIP, name: "Kuma Kafe" }, { key: "test-key" }, async () => ((reserved = true), true));
    expect(result.status).toBe("pin_only");
    expect(reserved).toBe(false);
  });

  it("an allowed reservation goes on to the one Google request", async () => {
    let fetches = 0;
    globalThis.fetch = (async () => {
      fetches++;
      return new Response(JSON.stringify({ places: [] }), { status: 200, headers: { "Content-Type": "application/json" } });
    }) as unknown as typeof fetch;
    const result = await searchBusiness(
      { tripId: TRIP, name: "Kuma Kafe", latitude: 34.665, longitude: 135.43 },
      { key: "test-key" },
      async () => true,
    );
    expect(fetches).toBe(1);
    expect(result.requests).toBe(1);
  });

  it("the Hebrew messages exist for search, identity and media", () => {
    expect(QUOTA_MESSAGES.search).toContain("מכסה היומית");
    expect(QUOTA_MESSAGES.identity).toContain("להמשיך מחר");
    expect(QUOTA_MESSAGES.media).toContain("מכסה יומית");
  });
});
