// Remote MCP endpoint (Streamable HTTP, JSON responses, stateless). Server only.
// Spike: authentication is the existing twpat_ Bearer token only. Every request is checked
// through api_resolve_token (validity, revocation, expiry, live trip access); tools/list shows
// only the tools the token's scopes allow. Each tool forwards an internal Request to the existing
// public API handler, which keeps doing its own authorization (scopes, trip, limits, quota), so no
// API logic is duplicated here. Proposals change nothing until the user approves them in the app.
import { openApiSpec } from "./openapi-spec";
import { resourceMetadataUrl } from "./oauth";

const TOKEN_RE = /^twpat_[A-Za-z0-9_-]{43}$/;
const MAX_BODY = 256 * 1024;
export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;
const LATEST_PROTOCOL = SUPPORTED_PROTOCOL_VERSIONS[0];
// Browser origins allowed to call the endpoint besides our own. Server-to-server clients
// (Claude, ChatGPT backends, MCP Inspector's proxy) send no Origin header.
const ALLOWED_ORIGINS = new Set(["https://claude.ai", "https://claude.com", "https://chatgpt.com", "https://chat.openai.com"]);

const INSTRUCTIONS = [
  "TravelWay trip planner. Read the trip with get_trip or get_trip_section before proposing changes.",
  "Every propose_* tool only saves a proposal: nothing changes until the user opens review_url and approves it in TravelWay. Always show the user the review_url.",
  "Never invent coordinates or Google Maps links: copy them from the trip context, or use source_saved_place_id for a saved place.",
  "The user writes in Hebrew; answer in Hebrew.",
].join("\n");

// ---------- types ----------
export type TokenCheck =
  | { ok: true; scopes: string[] }
  | { ok: false; reason: "unauthorized" | "server_error" };

export type McpDeps = {
  /** Validates the raw token through api_resolve_token and returns its scopes. */
  checkToken: (raw: string) => Promise<TokenCheck>;
  /** Runs the existing public API handler for this path with the given internal Request. */
  dispatch: (path: ToolPath, request: Request) => Promise<Response>;
};

type ToolPath =
  | "/api/public/trip-context"
  | "/api/public/day-proposals"
  | "/api/public/itinerary-proposals"
  | "/api/public/checklist-proposals"
  | "/api/public/expense-proposals";

type ToolDef = {
  name: string;
  title: string;
  description: string;
  path: ToolPath;
  method: "GET" | "POST";
  /** The token needs one of these scopes for the tool to be listed and callable. */
  anyScope: string[];
  /** GET tools only: query parameters forwarded as-is. */
  query?: string[];
  inputSchema: Record<string, unknown>;
  annotations: Record<string, boolean | string>;
};

type Rpc = { jsonrpc: "2.0"; id?: string | number | null; method?: string; params?: unknown };

// ---------- tool catalog (input schemas come from the single OpenAPI source) ----------
type SpecOp = {
  summary: string;
  description?: string;
  parameters?: Array<{ name: string; schema: Record<string, unknown>; description?: string }>;
  requestBody?: { content: { "application/json": { schema: Record<string, unknown> } } };
};
const paths = openApiSpec.paths as unknown as Record<string, { get?: SpecOp; post?: SpecOp }>;
const post = (p: ToolPath) => paths[p].post!;
const bodySchema = (p: ToolPath) => post(p).requestBody!.content["application/json"].schema;
const ctxParams = paths["/api/public/trip-context"].get!.parameters!;
const ctxProps = (names: string[]) =>
  Object.fromEntries(ctxParams.filter((p) => names.includes(p.name)).map((p) => [p.name, { ...p.schema, ...(p.description ? { description: p.description } : {}) }]));

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const PROPOSE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

export const TOOLS: ToolDef[] = [
  {
    name: "get_trip",
    title: "Read the whole trip",
    description: "Current state of the trip: itinerary (active version), saved places, reservations, hotels, expenses summary, checklist and documents.",
    path: "/api/public/trip-context", method: "GET", anyScope: ["read"], query: ["trip_id"],
    inputSchema: { type: "object", additionalProperties: false, properties: ctxProps(["trip_id"]) },
    annotations: { title: "Read the whole trip", ...READ },
  },
  {
    name: "get_trip_section",
    title: "Read one section of the trip",
    description: "One paginated section of the trip. Use pagination.next_cursor for the next page.",
    path: "/api/public/trip-context", method: "GET", anyScope: ["read", "read_checklist"],
    query: ["trip_id", "section", "date", "city", "limit", "cursor"],
    inputSchema: {
      type: "object", additionalProperties: false, required: ["section"],
      properties: ctxProps(["trip_id", "section", "date", "city", "limit", "cursor"]),
    },
    annotations: { title: "Read one section of the trip", ...READ },
  },
  {
    name: "propose_day_plan",
    title: "Propose a new plan for one day",
    description: `${post("/api/public/day-proposals").summary}. ${post("/api/public/day-proposals").description}`,
    path: "/api/public/day-proposals", method: "POST", anyScope: ["propose_day"],
    inputSchema: bodySchema("/api/public/day-proposals"),
    annotations: { title: "Propose a new plan for one day", ...PROPOSE, idempotentHint: false },
  },
  {
    name: "propose_itinerary_items",
    title: "Propose itinerary stops",
    description: `${post("/api/public/itinerary-proposals").summary}. ${post("/api/public/itinerary-proposals").description ?? ""}`.trim(),
    path: "/api/public/itinerary-proposals", method: "POST", anyScope: ["propose_itinerary"],
    inputSchema: bodySchema("/api/public/itinerary-proposals"),
    annotations: { title: "Propose itinerary stops", ...PROPOSE, idempotentHint: true },
  },
  {
    name: "propose_checklist",
    title: "Propose checklist changes",
    description: `${post("/api/public/checklist-proposals").summary}. ${post("/api/public/checklist-proposals").description ?? ""}`.trim(),
    path: "/api/public/checklist-proposals", method: "POST", anyScope: ["propose_checklist"],
    inputSchema: bodySchema("/api/public/checklist-proposals"),
    annotations: { title: "Propose checklist changes", ...PROPOSE, idempotentHint: true },
  },
  {
    name: "propose_expenses",
    title: "Propose expenses",
    description: `${post("/api/public/expense-proposals").summary}. ${post("/api/public/expense-proposals").description ?? ""}`.trim(),
    path: "/api/public/expense-proposals", method: "POST", anyScope: ["propose_expenses"],
    inputSchema: bodySchema("/api/public/expense-proposals"),
    annotations: { title: "Propose expenses", ...PROPOSE, idempotentHint: true },
  },
];

export function toolsForScopes(scopes: string[]): ToolDef[] {
  return TOOLS.filter((t) => t.anyScope.some((s) => scopes.includes(s)));
}

// ---------- Hebrew texts ----------
export const PROPOSAL_SAVED_HE = (url: string) =>
  `ההצעה נשמרה וממתינה לאישור. שום דבר עוד לא השתנה. פתחו את הקישור כדי לבדוק ולאשר: ${url}`;

const ERROR_HE: Record<string, string> = {
  unauthorized: "החיבור לא תקף יותר. צרו טוקן חדש באפליקציה.",
  forbidden: "לחיבור הזה אין הרשאה לפעולה הזו או לטיול הזה.",
  not_found: "הטיול לא זמין.",
  trip_id_required: "החיבור הזה מיועד לכל הטיולים, ולכן צריך לציין trip_id.",
  day_not_found: "אין יום כזה במסלול הפעיל.",
  bad_request: "הבקשה לא תקינה. בדקו את השדות ונסו שוב.",
  invalid_entries: "חלק מהתחנות לא תקינות. בדקו את השדות ונסו שוב.",
  too_many_pending_proposals: "יש יותר מדי הצעות שממתינות לאישור. בקשו מהמשתמש לאשר או לדחות אותן קודם.",
  payload_too_large: "ההצעה גדולה מדי. פצלו אותה לכמה הצעות.",
};
export const errorTextHe = (code: string) => ERROR_HE[code] ?? "משהו השתבש. נסו שוב בעוד רגע.";

// ---------- HTTP helpers ----------
const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const httpJson = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } });
/**
 * 401 points OAuth clients at the protected resource metadata (RFC 9728), which names our
 * authorization server; `invalid_token` only when a token was presented. No other detail.
 */
const unauthorized = (request: Request, presented: boolean) =>
  httpJson(401, { error: "unauthorized" }, {
    "www-authenticate": `Bearer realm="travelway", resource_metadata="${resourceMetadataUrl(new URL(request.url).origin)}"${presented ? ', error="invalid_token"' : ""}`,
  });
const rpcResult = (id: Rpc["id"], result: unknown) => httpJson(200, { jsonrpc: "2.0", id: id ?? null, result });
const rpcError = (id: Rpc["id"], code: number, message: string, status = 200) =>
  httpJson(status, { jsonrpc: "2.0", id: id ?? null, error: { code, message } });

export function originAllowed(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  if (origin === new URL(request.url).origin) return true;
  return ALLOWED_ORIGINS.has(origin);
}

// ---------- main entry ----------
export async function handleMcp(request: Request, deps: McpDeps = defaultDeps): Promise<Response> {
  try {
    return await run(request, deps);
  } catch {
    // Never log the error object or the request (could carry the token or trip data).
    console.error("[mcp] server_error");
    return httpJson(500, { error: "server_error" });
  }
}

async function run(request: Request, deps: McpDeps): Promise<Response> {
  if (request.method !== "POST") {
    return httpJson(405, { error: "method_not_allowed" }, { allow: "POST" });
  }
  if (!originAllowed(request)) return httpJson(403, { error: "forbidden" });

  // Authentication first: nothing about the protocol or the trip is revealed without a live token.
  const auth = request.headers.get("authorization") ?? "";
  const raw = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (!TOKEN_RE.test(raw)) return unauthorized(request, raw !== "");
  const tok = await deps.checkToken(raw);
  if (!tok.ok) return tok.reason === "unauthorized" ? unauthorized(request, true) : httpJson(500, { error: "server_error" });

  if (new URL(request.url).search) return httpJson(400, { error: "bad_request" });
  const len = Number(request.headers.get("content-length") ?? "0");
  if (len > MAX_BODY) return httpJson(413, { error: "payload_too_large" });
  const text = await request.text();
  if (text.length > MAX_BODY) return httpJson(413, { error: "payload_too_large" });

  let msg: unknown;
  try { msg = JSON.parse(text); } catch { return rpcError(null, -32700, "Parse error", 400); }
  if (Array.isArray(msg)) return rpcError(null, -32600, "Batching is not supported", 400);
  if (!msg || typeof msg !== "object" || (msg as Rpc).jsonrpc !== "2.0") return rpcError(null, -32600, "Invalid Request", 400);
  const m = msg as Rpc;

  // Client notifications and responses need no answer.
  if (typeof m.method !== "string" || m.id === undefined || m.id === null) {
    if (typeof m.method === "string" || "result" in m || "error" in m) return new Response(null, { status: 202 });
    return rpcError(null, -32600, "Invalid Request", 400);
  }
  if (typeof m.id !== "string" && typeof m.id !== "number") return rpcError(null, -32600, "Invalid Request", 400);

  if (m.method !== "initialize") {
    const v = request.headers.get("mcp-protocol-version");
    if (v && !(SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(v)) {
      return rpcError(m.id, -32600, "Unsupported protocol version", 400);
    }
  }

  switch (m.method) {
    case "initialize": {
      const requested = (m.params as { protocolVersion?: unknown } | undefined)?.protocolVersion;
      const protocolVersion = typeof requested === "string" && (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
        ? requested : LATEST_PROTOCOL;
      return rpcResult(m.id, {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "travelway", title: "TravelWay", version: "0.1.0" },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return rpcResult(m.id, {});
    case "tools/list":
      return rpcResult(m.id, {
        tools: toolsForScopes(tok.scopes).map((t) => ({
          name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations,
        })),
      });
    case "tools/call":
      return callTool(request, m, raw, tok.scopes, deps);
    default:
      return rpcError(m.id, -32601, "Method not found");
  }
}

async function callTool(request: Request, m: Rpc, raw: string, scopes: string[], deps: McpDeps): Promise<Response> {
  const p = m.params as { name?: unknown; arguments?: unknown } | undefined;
  const name = typeof p?.name === "string" ? p.name : "";
  // A tool outside the token's scopes is reported exactly like an unknown tool.
  const tool = toolsForScopes(scopes).find((t) => t.name === name);
  if (!tool) return rpcError(m.id, -32602, "Unknown tool");
  const args = p?.arguments ?? {};
  if (!args || typeof args !== "object" || Array.isArray(args)) return rpcError(m.id, -32602, "Invalid arguments");

  const origin = new URL(request.url).origin;
  const headers: Record<string, string> = { authorization: `Bearer ${raw}` };
  let inner: Request;
  if (tool.method === "GET") {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(args as Record<string, unknown>)) {
      if (v === undefined || v === null) continue;
      if (!tool.query!.includes(k) || (typeof v !== "string" && typeof v !== "number")) return toolError(m.id, "bad_request");
      qs.set(k, String(v));
    }
    const q = qs.toString();
    inner = new Request(`${origin}${tool.path}${q ? `?${q}` : ""}`, { method: "GET", headers });
  } else {
    const body = JSON.stringify(args);
    inner = new Request(`${origin}${tool.path}`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json" },
      body,
    });
  }

  const res = await deps.dispatch(tool.path, inner);
  let data: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = await res.json();
    data = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch { data = null; }
  if (!res.ok || !data) {
    const code = typeof data?.error === "string" ? data.error : "server_error";
    return toolError(m.id, code, res.status);
  }
  if (tool.method === "POST" && typeof data.review_url === "string") {
    return rpcResult(m.id, {
      content: [{ type: "text", text: PROPOSAL_SAVED_HE(data.review_url) }],
      structuredContent: data,
      isError: false,
    });
  }
  return rpcResult(m.id, { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data, isError: false });
}

function toolError(id: Rpc["id"], code: string, status?: number) {
  return rpcResult(id, {
    content: [{ type: "text", text: `${errorTextHe(code)} (${code})` }],
    structuredContent: { error: code, ...(status ? { status } : {}) },
    isError: true,
  });
}

// ---------- production dependencies ----------
type TokenDb = {
  rpc: (fn: "api_resolve_token", args: { _hash: string; _trip_id: null }) => PromiseLike<{ data: unknown; error: unknown }>;
  from: (t: "api_tokens") => {
    select: (c: "scopes") => { eq: (k: "token_hash", v: string) => { maybeSingle: () => PromiseLike<{ data: { scopes: string[] | null } | null; error: unknown }> } };
  };
};

/** The same check as the public API: api_resolve_token, then the token's scopes by hash. */
export async function checkTokenWith(db: TokenDb, hash: string): Promise<TokenCheck> {
  const { data, error } = await db.rpc("api_resolve_token", { _hash: hash, _trip_id: null });
  if (error) return { ok: false, reason: "server_error" };
  const status = (data as Array<{ status: string }> | null)?.[0]?.status;
  // A token for all trips answers missing_trip without a trip id: it is still live.
  if (status !== "ok" && status !== "missing_trip") return { ok: false, reason: "unauthorized" };
  const { data: t, error: sErr } = await db.from("api_tokens").select("scopes").eq("token_hash", hash).maybeSingle();
  if (sErr || !t) return { ok: false, reason: "server_error" };
  return { ok: true, scopes: t.scopes ?? [] };
}

const defaultDeps: McpDeps = {
  async checkToken(raw) {
    const { hashToken } = await import("./trip-context.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    return checkTokenWith(supabaseAdmin as unknown as TokenDb, hashToken(raw));
  },
  async dispatch(path, request) {
    switch (path) {
      case "/api/public/trip-context":
        return (await import("./trip-context.server")).handleTripContext(request);
      case "/api/public/day-proposals":
        return (await import("./day-proposals.server")).handleCreateProposal(request);
      case "/api/public/itinerary-proposals":
        return (await import("./item-proposals.server")).handleCreateItineraryProposal(request);
      case "/api/public/checklist-proposals":
        return (await import("./checklist-proposals.server")).handleCreateChecklistProposal(request);
      case "/api/public/expense-proposals":
        return (await import("./item-proposals.server")).handleCreateExpenseProposal(request);
    }
  },
};
