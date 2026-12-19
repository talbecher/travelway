// @ts-nocheck -- run with `bun test`
import { describe, expect, mock, test } from "bun:test";
import { guardConsentFraming } from "./frame-guard";

// The real server entry (src/server.ts) with TanStack replaced by a stub that answers HTML.
mock.module("@tanstack/react-start/server-entry", () => ({
  default: { fetch: async () => new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } }) },
}));
const server = (await import("../server")).default;
const O = "https://travelway.lovable.app";

describe("consent page framing guard", () => {
  test("/oauth/authorize SSR answer refuses framing", async () => {
    for (const path of ["/oauth/authorize?client_id=x&state=1", "/oauth/authorize/"]) {
      const res = await server.fetch(new Request(`${O}${path}`), {}, {});
      expect(res.status).toBe(200);
      expect(res.headers.get("x-frame-options")).toBe("DENY");
      expect(res.headers.get("content-security-policy")).toBe("frame-ancestors 'none'");
      expect(await res.text()).toBe("<html></html>");
    }
  });
  test("other paths are untouched (Lovable preview runs in an iframe)", async () => {
    for (const path of ["/", "/ai-access", "/oauth/other", "/api/mcp", "/oauth/authorizex", "/.well-known/oauth-authorization-server"]) {
      const res = await server.fetch(new Request(`${O}${path}`), {}, {});
      expect(res.headers.get("x-frame-options")).toBe(null);
      expect(res.headers.get("content-security-policy")).toBe(null);
    }
  });
  test("error pages on the consent path are guarded too; an existing CSP is kept", () => {
    const res = guardConsentFraming("/oauth/authorize", new Response("x", { status: 500, headers: { "content-security-policy": "default-src 'self'" } }));
    expect(res.status).toBe(500);
    expect(res.headers.get("x-frame-options")).toBe("DENY");
    expect(res.headers.get("content-security-policy")).toBe("default-src 'self'; frame-ancestors 'none'");
  });
});
