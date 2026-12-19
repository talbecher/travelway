import { createFileRoute } from "@tanstack/react-router";

// Remote MCP endpoint (Streamable HTTP, JSON responses only, no server-sent stream).
// Proposal tools save a pending proposal only; applying happens in the app after approval.
export const Route = createFileRoute("/api/mcp")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const { handleMcp } = await import("@/lib/mcp.server");
        return handleMcp(request);
      },
      GET: async ({ request }) => (await import("@/lib/mcp.server")).handleMcp(request),
      PUT: async ({ request }) => (await import("@/lib/mcp.server")).handleMcp(request),
      PATCH: async ({ request }) => (await import("@/lib/mcp.server")).handleMcp(request),
      DELETE: async ({ request }) => (await import("@/lib/mcp.server")).handleMcp(request),
    },
  },
});
