import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { isOAuthConsentPath } from "./lib/legal";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

/**
 * Clickjacking guard for the OAuth consent page only: no site may frame /oauth/authorize, so an
 * "אשר" click cannot be tricked out of the user. Every other path keeps its headers unchanged
 * (Lovable's preview runs the app inside an iframe).
 */
function guardConsentFraming(pathname: string, response: Response): Response {
  if (!isOAuthConsentPath(pathname)) return response;
  const headers = new Headers(response.headers);
  headers.set("x-frame-options", "DENY");
  const csp = headers.get("content-security-policy");
  headers.set("content-security-policy", csp ? `${csp}; frame-ancestors 'none'` : "frame-ancestors 'none'");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function handle(request: Request, env: unknown, ctx: unknown): Promise<Response> {
  try {
    // OAuth metadata for the MCP connector (RFC 9728 / RFC 8414), answered before TanStack.
    if (new URL(request.url).pathname.startsWith("/.well-known/oauth-")) {
      const { handleWellKnown } = await import("./lib/oauth.server");
      const doc = handleWellKnown(request);
      if (doc) return doc;
    }
    const handler = await getServerEntry();
    const response = await handler.fetch(request, env, ctx);
    return await normalizeCatastrophicSsrResponse(response);
  } catch (error) {
    console.error(error);
    return new Response(renderErrorPage(), {
      status: 500,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    // Every answer for /oauth/authorize (SSR HTML and error pages included) refuses framing.
    return guardConsentFraming(new URL(request.url).pathname, await handle(request, env, ctx));
  },
};
