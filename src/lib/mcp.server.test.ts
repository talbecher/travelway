// @ts-nocheck -- run with `bun test`
import { describe, expect, test } from "bun:test";
import { checkTokenWith, handleMcp, PROPOSAL_SAVED_HE, proposalsInboxUrl, TOOLS, toolsForScopes } from "./mcp.server";
import { openApiSpec } from "./openapi-spec";

const TOKEN = "twpat_" + "A".repeat(43);
const URL_ = "https://travelway.lovable.app/api/mcp";
const ALL = ["read", "propose_day", "propose_itinerary", "propose_checklist", "propose_expenses"];

function deps({ check = { ok: true, scopes: ALL }, respond = () => new Response(JSON.stringify({ ok: 1 }), { status: 200 }) } = {}) {
  const calls = { check: [], dispatch: [] };
  return {
    calls,
    d: {
      checkToken: async (raw) => { calls.check.push(raw); return check; },
      dispatch: async (path, req) => { calls.dispatch.push({ path, req, body: req.method === "POST" ? await req.clone().text() : null }); return respond(path, req); },
    },
  };
}

function req(body, { token = TOKEN, headers = {}, method = "POST", url = URL_ } = {}) {
  const h = { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers };
  if (token !== null) h.authorization = `Bearer ${token}`;
  return new Request(url, { method, headers: h, body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined });
}
const rpc = (method, params, id = 1) => ({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
const call = (name, args, id = 1) => rpc("tools/call", { name, arguments: args }, id);

describe("authentication", () => {
  test("no token: 401 without details, token check not called", async () => {
    const { d, calls } = deps();
    const res = await handleMcp(req(rpc("tools/list"), { token: null }), d);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
    expect(res.headers.get("www-authenticate")).toContain("Bearer");
    expect(calls.check.length).toBe(0);
  });
  test("malformed token or other scheme: 401", async () => {
    const { d, calls } = deps();
    for (const auth of ["Bearer abc", "Bearer twpat_short", `Basic ${TOKEN}`, `bearer ${TOKEN}`]) {
      const r = new Request(URL_, { method: "POST", headers: { authorization: auth }, body: JSON.stringify(rpc("ping")) });
      const res = await handleMcp(r, d);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "unauthorized" });
    }
    expect(calls.check.length).toBe(0);
  });
  test("revoked, expired or unknown token: 401, same body", async () => {
    const { d } = deps({ check: { ok: false, reason: "unauthorized" } });
    const res = await handleMcp(req(rpc("initialize", { protocolVersion: "2025-06-18" })), d);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });
  test("authentication runs before parsing: garbage body with a bad token is 401, not a parse error", async () => {
    const { d } = deps({ check: { ok: false, reason: "unauthorized" } });
    const res = await handleMcp(req("{not json"), d);
    expect(res.status).toBe(401);
  });
  test("token check failure: 500 without details", async () => {
    const { d } = deps({ check: { ok: false, reason: "server_error" } });
    const res = await handleMcp(req(rpc("ping")), d);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "server_error" });
  });
  test("the raw token is passed to the check, never the header", async () => {
    const { d, calls } = deps();
    await handleMcp(req(rpc("ping")), d);
    expect(calls.check).toEqual([TOKEN]);
  });
  test("foreign browser Origin: 403; allowed or absent Origin passes", async () => {
    const { d } = deps();
    expect((await handleMcp(req(rpc("ping"), { headers: { origin: "https://evil.example" } }), d)).status).toBe(403);
    expect((await handleMcp(req(rpc("ping"), { headers: { origin: "https://claude.ai" } }), d)).status).toBe(200);
    expect((await handleMcp(req(rpc("ping"), { headers: { origin: "https://travelway.lovable.app" } }), d)).status).toBe(200);
    expect((await handleMcp(req(rpc("ping")), d)).status).toBe(200);
  });
});

describe("checkTokenWith (api_resolve_token)", () => {
  const db = (status, { rpcError = null, scopes = ["read"], selError = null } = {}) => {
    const seen = {};
    return {
      seen,
      rpc: async (fn, args) => { seen.rpc = { fn, args }; return { data: rpcError ? null : [{ status }], error: rpcError }; },
      from: (t) => ({ select: (c) => ({ eq: (k, v) => ({ maybeSingle: async () => { seen.sel = { t, c, k, v }; return { data: selError ? null : { scopes }, error: selError }; } }) }) }),
    };
  };
  test("ok returns scopes; the hash and no trip id are sent", async () => {
    const x = db("ok", { scopes: ["read", "propose_day"] });
    expect(await checkTokenWith(x, "h1")).toEqual({ ok: true, scopes: ["read", "propose_day"] });
    expect(x.seen.rpc).toEqual({ fn: "api_resolve_token", args: { _hash: "h1", _trip_id: null } });
    expect(x.seen.sel).toEqual({ t: "api_tokens", c: "scopes", k: "token_hash", v: "h1" });
  });
  test("all-trips token (missing_trip) is live", async () => {
    expect((await checkTokenWith(db("missing_trip"), "h")).ok).toBe(true);
  });
  test("invalid, revoked, expired and no_access are unauthorized", async () => {
    for (const s of ["invalid", "revoked", "expired", "no_access", "scope_mismatch", undefined]) {
      expect(await checkTokenWith(db(s), "h")).toEqual({ ok: false, reason: "unauthorized" });
    }
  });
  test("database errors are server_error", async () => {
    expect(await checkTokenWith(db("ok", { rpcError: { message: "x" } }), "h")).toEqual({ ok: false, reason: "server_error" });
    expect(await checkTokenWith(db("ok", { selError: { message: "x" } }), "h")).toEqual({ ok: false, reason: "server_error" });
  });
});

describe("protocol", () => {
  test("initialize negotiates a supported version and declares tools", async () => {
    const { d } = deps();
    const r = await (await handleMcp(req(rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } })), d)).json();
    expect(r.jsonrpc).toBe("2.0");
    expect(r.id).toBe(1);
    expect(r.result.protocolVersion).toBe("2025-06-18");
    expect(r.result.capabilities).toEqual({ tools: { listChanged: false } });
    expect(r.result.serverInfo.name).toBe("travelway");
    expect(typeof r.result.instructions).toBe("string");
  });
  test("initialize with an unknown version answers the latest supported one", async () => {
    const { d } = deps();
    const r = await (await handleMcp(req(rpc("initialize", { protocolVersion: "1999-01-01" })), d)).json();
    expect(r.result.protocolVersion).toBe("2025-11-25");
  });
  test("notifications get 202 with no body", async () => {
    const { d } = deps();
    const res = await handleMcp(req({ jsonrpc: "2.0", method: "notifications/initialized" }), d);
    expect(res.status).toBe(202);
    expect(await res.text()).toBe("");
  });
  test("ping, unknown method, string ids", async () => {
    const { d } = deps();
    expect((await (await handleMcp(req(rpc("ping", undefined, "a1")), d)).json())).toEqual({ jsonrpc: "2.0", id: "a1", result: {} });
    const r = await (await handleMcp(req(rpc("resources/list")), d)).json();
    expect(r.error.code).toBe(-32601);
  });
  test("parse error, batch and invalid request", async () => {
    const { d } = deps();
    let res = await handleMcp(req("{oops"), d);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe(-32700);
    res = await handleMcp(req([rpc("ping")]), d);
    expect(res.status).toBe(400);
    expect((await res.json()).error.code).toBe(-32600);
    res = await handleMcp(req({ id: 1, method: "ping" }), d);
    expect((await res.json()).error.code).toBe(-32600);
    res = await handleMcp(req({ jsonrpc: "2.0", id: { x: 1 }, method: "ping" }), d);
    expect((await res.json()).error.code).toBe(-32600);
  });
  test("unsupported MCP-Protocol-Version header after initialize: 400", async () => {
    const { d } = deps();
    const res = await handleMcp(req(rpc("tools/list"), { headers: { "mcp-protocol-version": "1999-01-01" } }), d);
    expect(res.status).toBe(400);
    const ok = await handleMcp(req(rpc("tools/list"), { headers: { "mcp-protocol-version": "2025-06-18" } }), d);
    expect(ok.status).toBe(200);
  });
  test("GET (no SSE stream) and DELETE: 405 before authentication", async () => {
    const { d, calls } = deps();
    for (const method of ["GET", "DELETE"]) {
      const res = await handleMcp(req(null, { method, token: null }), d);
      expect(res.status).toBe(405);
      expect(res.headers.get("allow")).toBe("POST");
    }
    expect(calls.check.length).toBe(0);
  });
  test("query string or oversized body is rejected", async () => {
    const { d } = deps();
    expect((await handleMcp(req(rpc("ping"), { url: `${URL_}?x=1` }), d)).status).toBe(400);
    const big = JSON.stringify(call("propose_day_plan", { date: "2031-01-01", note: "x".repeat(300 * 1024), entries: [] }));
    expect((await handleMcp(req(big), d)).status).toBe(413);
  });
});

describe("permissions", () => {
  const names = (scopes) => toolsForScopes(scopes).map((t) => t.name);
  test("read-only token lists only read tools", () => {
    expect(names(["read"])).toEqual(["get_planning_brief", "get_trip", "get_trip_section"]);
  });
  test("checklist-only token lists only the section reader", () => {
    expect(names(["read_checklist"])).toEqual(["get_trip_section"]);
    expect(names(["read_checklist", "propose_checklist"])).toEqual(["get_trip_section", "propose_checklist"]);
  });
  test("each propose tool needs its own scope; propose scopes never imply read", () => {
    expect(names(["propose_day"])).toEqual(["propose_day_plan"]);
    expect(names(["propose_expenses"])).toEqual(["propose_expenses"]);
    expect(names(ALL)).toEqual(["get_planning_brief", "get_trip", "get_trip_section", "propose_day_plan", "propose_itinerary_items", "propose_checklist", "propose_expenses"]);
    expect(names([])).toEqual([]);
  });
  test("tools/list follows the token's scopes", async () => {
    const { d } = deps({ check: { ok: true, scopes: ["read"] } });
    const r = await (await handleMcp(req(rpc("tools/list")), d)).json();
    expect(r.result.tools.map((t) => t.name)).toEqual(["get_planning_brief", "get_trip", "get_trip_section"]);
  });
  test("calling a tool outside the scopes looks like an unknown tool and is not forwarded", async () => {
    const { d, calls } = deps({ check: { ok: true, scopes: ["read"] } });
    const r = await (await handleMcp(req(call("propose_day_plan", { date: "2031-01-01", entries: [{ title: "x", entry_type: "food" }] })), d)).json();
    expect(r.error.code).toBe(-32602);
    const u = await (await handleMcp(req(call("drop_tables", {})), d)).json();
    expect(u.error).toEqual(r.error);
    expect(calls.dispatch.length).toBe(0);
  });
  test("read tools are readOnlyHint; propose tools are not destructive and not read-only", () => {
    for (const t of TOOLS) {
      if (t.name.startsWith("get_")) expect(t.annotations.readOnlyHint).toBe(true);
      else { expect(t.annotations.readOnlyHint).toBe(false); expect(t.annotations.destructiveHint).toBe(false); }
    }
  });
  test("propose input schemas come from the OpenAPI source", () => {
    const t = TOOLS.find((x) => x.name === "propose_day_plan");
    expect(t.inputSchema).toBe(openApiSpec.paths["/api/public/day-proposals"].post.requestBody.content["application/json"].schema);
  });
});

describe("tools/call forwarding", () => {
  test("get_trip_section forwards GET with the token and only known query params", async () => {
    const { d, calls } = deps({ respond: () => new Response(JSON.stringify({ section: "checklist", items: [] }), { status: 200 }) });
    const r = await (await handleMcp(req(call("get_trip_section", { section: "checklist", limit: 5 })), d)).json();
    expect(r.result.isError).toBe(false);
    expect(r.result.structuredContent).toEqual({ section: "checklist", items: [] });
    expect(JSON.parse(r.result.content[0].text)).toEqual({ section: "checklist", items: [] });
    const { path, req: inner } = calls.dispatch[0];
    expect(path).toBe("/api/public/trip-context");
    expect(inner.method).toBe("GET");
    expect(inner.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(new URL(inner.url).search).toBe("?section=checklist&limit=5");
    expect(new URL(inner.url).origin).toBe("https://travelway.lovable.app");
  });
  test("get_trip with no arguments sends no query string", async () => {
    const { d, calls } = deps();
    await handleMcp(req(rpc("tools/call", { name: "get_trip" })), d);
    expect(new URL(calls.dispatch[0].req.url).search).toBe("");
  });
  test("unknown or non-scalar read arguments fail as a tool error without forwarding", async () => {
    const { d, calls } = deps();
    for (const args of [{ section: "checklist", evil: "1" }, { section: { $ne: 1 } }]) {
      const r = await (await handleMcp(req(call("get_trip_section", args)), d)).json();
      expect(r.result.isError).toBe(true);
      expect(r.result.structuredContent.error).toBe("bad_request");
    }
    const bad = await (await handleMcp(req(call("get_trip", ["x"])), d)).json();
    expect(bad.error.code).toBe(-32602);
    expect(calls.dispatch.length).toBe(0);
  });
  test("propose_day_plan forwards the arguments as the body and answers in Hebrew with review_url", async () => {
    const url = "https://travelway.lovable.app/day-proposals/abc";
    const { d, calls } = deps({ respond: () => new Response(JSON.stringify({ id: "abc", status: "pending", review_url: url }), { status: 201 }) });
    const args = { date: "2031-01-01", entries: [{ title: "ראמן", entry_type: "food", time_of_day: "12:00" }] };
    const r = await (await handleMcp(req(call("propose_day_plan", args, 7)), d)).json();
    expect(r.id).toBe(7);
    expect(r.result.isError).toBe(false);
    expect(r.result.content[0].text).toBe(PROPOSAL_SAVED_HE(url));
    expect(r.result.content[0].text).toContain("ממתינה לאישור");
    expect(r.result.content[0].text).toContain("https://travelway.lovable.app/proposals");
    expect(r.result.structuredContent.review_url).toBe(url);
    const { path, req: inner, body } = calls.dispatch[0];
    expect(path).toBe("/api/public/day-proposals");
    expect(inner.method).toBe("POST");
    expect(new URL(inner.url).search).toBe("");
    expect(inner.headers.get("authorization")).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(body)).toEqual(args);
  });
  test("each propose tool goes to its own handler", async () => {
    const { d, calls } = deps({ respond: () => new Response(JSON.stringify({ review_url: "u" }), { status: 201 }) });
    for (const n of ["propose_itinerary_items", "propose_checklist", "propose_expenses"]) await handleMcp(req(call(n, { request_id: "x", operations: [] })), d);
    expect(calls.dispatch.map((c) => c.path)).toEqual(["/api/public/itinerary-proposals", "/api/public/checklist-proposals", "/api/public/expense-proposals"]);
  });
  test("handler errors become tool errors with a Hebrew sentence and the code", async () => {
    const cases = [
      [403, "forbidden", "הרשאה"],
      [429, "too_many_pending_proposals", "יותר מדי הצעות"],
      [404, "day_not_found", "אין יום כזה"],
      [401, "unauthorized", "החיבור לא תקף"],
      [500, "server_error", "משהו השתבש"],
    ];
    for (const [status, code, he] of cases) {
      const { d } = deps({ respond: () => new Response(JSON.stringify({ error: code }), { status }) });
      const r = await (await handleMcp(req(call("propose_day_plan", { date: "2031-01-01", entries: [] })), d)).json();
      expect(r.result.isError).toBe(true);
      expect(r.result.content[0].text).toContain(he);
      expect(r.result.content[0].text).toContain(`(${code})`);
      expect(r.result.structuredContent).toEqual({ error: code, status });
    }
  });
  test("a non-JSON handler answer is a generic tool error", async () => {
    const { d } = deps({ respond: () => new Response("<html>", { status: 502 }) });
    const r = await (await handleMcp(req(call("get_trip", {})), d)).json();
    expect(r.result.isError).toBe(true);
    expect(r.result.structuredContent.error).toBe("server_error");
  });
  test("a throwing handler is a 500 without details", async () => {
    const d = { checkToken: async () => ({ ok: true, scopes: ALL }), dispatch: async () => { throw new Error("secret detail"); } };
    const res = await handleMcp(req(call("get_trip", {})), d);
    expect(res.status).toBe(500);
    expect(await res.text()).not.toContain("secret");
  });
});

describe("get_planning_brief", () => {
  const TRIP = "99999999-9999-4999-8999-999999999999";
  const full = {
    trip: { id: TRIP, name: "יפן", start_date: "2027-04-01", end_date: "2027-04-03", destination: "יפן", num_travelers: 2 },
    itinerary_days: [
      { date: "2027-04-01", day_number: 1, city: null, item_count: 1, items: [{ type: "flight", title: "נחיתה", time_of_day: "15:00" }] },
      { date: "2027-04-02", day_number: 2, city: null, item_count: 0, items: [] },
      { date: "2027-04-03", day_number: 3, city: "Nikko", item_count: 0, items: [] },
    ],
    itinerary_items: { items_included: true, total: 1 },
    hotels: { items_included: true, total: 1, items: [{ name: "Gracery", city: "Tokyo", checkin_date: "2027-04-01", checkout_date: "2027-04-03" }] },
  };
  const placesPage1 = { items: [{ id: "11111111-1111-4111-8111-111111111111", name: "Senso-ji", type: "attraction", city: "Tokyo", latitude: 35.7, longitude: 139.8 }], pagination: { next_cursor: "c2" } };
  const placesPage2 = { items: [{ id: "22222222-2222-4222-8222-222222222222", name: "Kegon Falls", type: "attraction", city: "Nikko", latitude: null, longitude: null }], pagination: { next_cursor: null } };
  const respond = (_path, r) => {
    const q = new URL(r.url).searchParams;
    if (!q.get("section")) return new Response(JSON.stringify(full), { status: 200 });
    if (q.get("section") === "saved_places") return new Response(JSON.stringify(q.get("cursor") === "c2" ? placesPage2 : placesPage1), { status: 200 });
    return new Response(JSON.stringify({ error: "bad_request" }), { status: 400 });
  };

  test("listed for read tokens, read-only, and first", () => {
    const t = TOOLS[0];
    expect(t.name).toBe("get_planning_brief");
    expect(t.annotations.readOnlyHint).toBe(true);
    expect(toolsForScopes(["read_checklist"]).map((x) => x.name)).not.toContain("get_planning_brief");
  });

  test("builds the brief from trip-context only, profile by the answered trip id", async () => {
    const { d, calls } = deps({ respond });
    const profileCalls = [];
    d.readProfile = async (id) => { profileCalls.push(id); return { travel_pace: "relaxed", travel_interests: ["food"] }; };
    const r = await (await handleMcp(req(call("get_planning_brief", {})), d)).json();
    expect(r.result.isError).toBe(false);
    const text = r.result.content[0].text;
    expect(text).toContain("- יום 2 | 2027-04-02 | Tokyo | ריק");
    expect(text).toContain("- יום 3 | 2027-04-03 | Nikko | ריק");
    expect(text).toContain("[22222222-2222-4222-8222-222222222222] Kegon Falls");
    expect(text).toContain("קצב: רגוע");
    expect(r.result.structuredContent.stats).toMatchObject({ totalDays: 3, emptyDays: 2, fixedDays: 1, places: 2 });
    expect(profileCalls).toEqual([TRIP]);
    expect(calls.dispatch.every((c) => c.path === "/api/public/trip-context" && c.req.headers.get("authorization") === `Bearer ${TOKEN}`)).toBe(true);
    expect(calls.dispatch.map((c) => new URL(c.req.url).search)).toEqual(["", "?section=saved_places&limit=200", "?section=saved_places&limit=200&cursor=c2"]);
  });

  test("trip_id is forwarded; other arguments are refused", async () => {
    const { d, calls } = deps({ respond });
    await handleMcp(req(call("get_planning_brief", { trip_id: TRIP })), d);
    expect(new URL(calls.dispatch[0].req.url).searchParams.get("trip_id")).toBe(TRIP);
    const bad = await (await handleMcp(req(call("get_planning_brief", { section: "hotels" })), d)).json();
    expect(bad.result.isError).toBe(true);
  });

  test("API errors are passed on as tool errors", async () => {
    const { d } = deps({ respond: () => new Response(JSON.stringify({ error: "forbidden" }), { status: 403 }) });
    const r = await (await handleMcp(req(call("get_planning_brief", {})), d)).json();
    expect(r.result.isError).toBe(true);
    expect(r.result.structuredContent.error).toBe("forbidden");
  });

  test("propose_day_plan explains the flow and the batches for trips over 20 days", () => {
    const t = TOOLS.find((x) => x.name === "propose_day_plan");
    expect(t.description).toContain("call get_planning_brief first");
    expect(t.description).toContain("At most 20 proposals can wait for approval");
    expect(t.description).toContain("ask the user to approve them in TravelWay");
  });
});

describe("proposals inbox link", () => {
  test("built from the review_url's own origin; nothing for a malformed url", () => {
    expect(proposalsInboxUrl("https://travelway.lovable.app/item-proposals/x")).toBe("https://travelway.lovable.app/proposals");
    expect(proposalsInboxUrl("not a url")).toBe(null);
    expect(PROPOSAL_SAVED_HE("not a url")).not.toContain("/proposals");
  });
});
