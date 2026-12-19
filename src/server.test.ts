// @ts-nocheck -- run with `bun test`
import { describe, expect, mock, test } from "bun:test";

// The real server entry (src/server.ts) with TanStack replaced by a stub: HTML, a 500 for /oauth/authorize?boom,
// and an existing CSP for ?csp.
mock.module("@tanstack/react-start/server-entry", () => ({
  default: {
    fetch: async (req) => {
      const u = new URL(req.url);
      if (u.searchParams.has("boom")) throw new Error("boom");
      const headers = { "content-type": "text/html" };
      if (u.searchParams.has("csp")) headers["content-security-policy"] = "default-src 'self'";
      return new Response("<html></html>", { status: 200, headers });
    },
  },
}));
const server = (await import("./server")).default;
const O = "https://travelway.lovable.app";
const get = (path) => server.fetch(new Request(`${O}${path}`), {}, {});

describe("consent page framing guard (src/server.ts)", () => {
  test("/oauth/authorize SSR answer refuses framing", async () => {
    for (const path of ["/oauth/authorize?client_id=x&state=1", "/oauth/authorize/"]) {
      const res = await get(path);
      expect(res.status).toBe(200);
      expect(res.headers.get("x-frame-options")).toBe("DENY");
      expect(res.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
      expect(await res.text()).toBe("<html></html>");
    }
  });
  test("other paths are untouched (Lovable preview runs in an iframe)", async () => {
    for (const path of ["/", "/ai-access", "/oauth/other", "/api/mcp", "/oauth/authorizex", "/.well-known/oauth-authorization-server", "/?csp"]) {
      const res = await get(path);
      expect(res.headers.get("x-frame-options")).toBe(null);
      expect(res.headers.get("content-security-policy")).toBe(path === "/?csp" ? "default-src 'self'" : null);
    }
  });
  test("error page on the consent path is guarded too; an existing CSP is kept", async () => {
    const err = await get("/oauth/authorize?boom=1");
    expect(err.status).toBe(500);
    expect(err.headers.get("x-frame-options")).toBe("DENY");
    expect(err.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
    const csp = await get("/oauth/authorize?csp=1");
    expect(csp.headers.get("content-security-policy")).toBe("default-src 'self'; frame-ancestors 'none'");
  });
});
