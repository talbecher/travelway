import { isOAuthConsentPath } from "./legal";

/**
 * Clickjacking guard for the OAuth consent page only: no site may frame /oauth/authorize, so an
 * "אשר" click cannot be tricked out of the user. Every other path keeps its headers unchanged
 * (Lovable's preview runs the app inside an iframe).
 */
export function guardConsentFraming(pathname: string, response: Response): Response {
  if (!isOAuthConsentPath(pathname)) return response;
  const headers = new Headers(response.headers);
  headers.set("x-frame-options", "DENY");
  const csp = headers.get("content-security-policy");
  headers.set("content-security-policy", csp ? `${csp}; frame-ancestors 'none'` : "frame-ancestors 'none'");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
