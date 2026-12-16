// @ts-ignore -- uses the project's existing bun test runner.
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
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

describe("reserveGoogleQuota: limits block, failed checks do not", () => {
  const realError = console.error;
  const realWarn = console.warn;
  let errors: string[] = [];
  let warns: string[] = [];
  beforeEach(() => {
    errors = [];
    warns = [];
    console.error = (...a: unknown[]) => void errors.push(a.map(String).join(" "));
    console.warn = (...a: unknown[]) => void warns.push(a.map(String).join(" "));
  });
  afterEach(() => {
    console.error = realError;
    console.warn = realWarn;
  });

  it("passes the arguments and allows on ok, logging nothing", async () => {
    const calls: QuotaRpcArgs[] = [];
    const rpc = async (a: QuotaRpcArgs) => (calls.push(a), { data: "ok", error: null });
    expect(await reserveGoogleQuota(rpc, USER, "destination", 4)).toBe(true);
    expect(calls).toEqual([
      { _user: USER, _kind: "destination", _units: 4, _user_limit: 20, _global_limit: 3000 },
    ]);
    expect(errors).toEqual([]);
    expect(warns).toEqual([]);
  });

  it("a reached limit blocks (console.warn, no check_failed)", async () => {
    for (const data of ["user_limit", "global_limit"]) {
      expect(await reserveGoogleQuota(async () => ({ data, error: null }), USER, "photo", 1)).toBe(
        false,
      );
    }
    expect(warns).toEqual([
      "[google-quota] photo not allowed: user_limit",
      "[google-quota] photo not allowed: global_limit",
    ]);
    expect(errors).toEqual([]);
  });

  it("an RPC error allows Google and logs its code and message, without the user id", async () => {
    const rpc = async () => ({
      data: null,
      error: {
        code: "PGRST202",
        message: `Could not find the function public.consume_google_quota for ${USER}\nin the schema cache`,
      },
    });
    expect(await reserveGoogleQuota(rpc, USER, "autocomplete", 1)).toBe(true);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toStartWith("[google-quota] check_failed kind=autocomplete code=PGRST202 msg=");
    expect(errors[0]).toContain("Could not find the function");
    expect(errors[0]).not.toContain(USER);
    expect(errors[0]).not.toContain("\n");
  });

  it("a thrown error allows Google and logs its name and message", async () => {
    const rpc = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await reserveGoogleQuota(rpc, USER, "details", 1)).toBe(true);
    expect(errors).toEqual(["[google-quota] check_failed kind=details code=TypeError msg=fetch failed"]);
  });

  it("invalid or unexpected answers allow Google and log code=unexpected", async () => {
    for (const data of ["invalid", null, true, "something"]) {
      expect(await reserveGoogleQuota(async () => ({ data, error: null }), USER, "media", 1)).toBe(
        true,
      );
    }
    expect(errors).toHaveLength(4);
    expect(errors[0]).toBe("[google-quota] check_failed kind=media code=unexpected msg=invalid");
    expect(errors.every((e) => e.includes("code=unexpected"))).toBe(true);
  });

  it("bad arguments skip the RPC, allow Google and log code=bad_args", async () => {
    let called = false;
    const rpc = async () => ((called = true), { data: "ok", error: null });
    expect(await reserveGoogleQuota(rpc, USER, "media", 11)).toBe(true);
    expect(await reserveGoogleQuota(rpc, "", "media", 1)).toBe(true);
    expect(called).toBe(false);
    expect(errors).toEqual([
      "[google-quota] check_failed kind=media code=bad_args msg=units=11 user=set",
      "[google-quota] check_failed kind=media code=bad_args msg=units=1 user=missing",
    ]);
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
