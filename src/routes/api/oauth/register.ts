import { createFileRoute } from "@tanstack/react-router";

// OAuth dynamic client registration (RFC 7591) for the MCP connector. Public clients only;
// redirect URIs must be on the closed list in src/lib/oauth.ts.
const handle = async ({ request }: { request: Request }) => (await import("@/lib/oauth.server")).handleRegister(request);

export const Route = createFileRoute("/api/oauth/register")({
  server: { handlers: { POST: handle, OPTIONS: handle, GET: handle } },
});
