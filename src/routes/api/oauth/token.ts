import { createFileRoute } from "@tanstack/react-router";

// OAuth token endpoint: authorization_code (PKCE S256 required) and refresh_token.
// Every failure answers the same invalid_grant.
const handle = async ({ request }: { request: Request }) => (await import("@/lib/oauth.server")).handleToken(request);

export const Route = createFileRoute("/api/oauth/token")({
  server: { handlers: { POST: handle, OPTIONS: handle, GET: handle } },
});
