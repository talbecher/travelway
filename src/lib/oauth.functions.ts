import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { consentScopes, redirectHost } from "./oauth";

// The /oauth/authorize query, passed through as strings and validated on the server each time.
const params = z.record(z.string(), z.string().max(2000)).refine((v) => Object.keys(v).length <= 20);

export type OAuthConsentInfo =
  | { kind: "ok"; clientName: string; redirectHost: string; loopback: boolean }
  | { kind: "fatal" }
  | { kind: "redirect"; url: string }
  | { kind: "unavailable" };

const origin = () => new URL(getRequest().url).origin;

/** What the consent page shows. Rechecked in approveOAuthConsent, so nothing here is trusted later. */
export const getOAuthConsent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ params }).parse(d))
  .handler(async ({ data }): Promise<OAuthConsentInfo> => {
    const { adminDb, checkConsentRequest } = await import("./oauth.server");
    const c = await checkConsentRequest(await adminDb(), data.params, origin());
    if (c.kind !== "ok") return c;
    return { kind: "ok", clientName: c.clientName, redirectHost: redirectHost(c.req.redirectUri), loopback: c.redirectKind === "loopback" };
  });

/**
 * The user's answer. Approve: checks live access to the chosen trip with the user's own session
 * (RLS), stores a single-use code (SHA-256 only, 60 seconds) and returns the redirect with it.
 * Deny: returns the redirect with error=access_denied.
 */
export const approveOAuthConsent = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      params,
      decision: z.enum(["approve", "deny"]),
      tripId: z.string().uuid().nullable(),
      choice: z.object({ itinerary: z.boolean(), checklist: z.boolean(), expenses: z.boolean(), documents: z.boolean() }),
    }).parse(d),
  )
  .handler(async ({ data, context }): Promise<{ url: string } | { error: "fatal" | "no_trip" | "unavailable" }> => {
    const { adminDb, checkConsentRequest, denyRedirect, issueCode } = await import("./oauth.server");
    const db = await adminDb();
    const o = origin();
    const c = await checkConsentRequest(db, data.params, o);
    if (c.kind === "fatal" || c.kind === "unavailable") return { error: c.kind };
    if (c.kind === "redirect") return { url: c.url };
    if (data.decision === "deny") return { url: denyRedirect(c.req, o) };
    if (!data.tripId) return { error: "no_trip" };
    const { data: trip } = await context.supabase.from("trips").select("id").eq("id", data.tripId).maybeSingle();
    if (!trip) return { error: "no_trip" };
    const url = await issueCode(db, { req: c.req, userId: context.userId, tripId: trip.id, scopes: consentScopes(data.choice), origin: o, now: Date.now() });
    return url ? { url } : { error: "unavailable" };
  });
