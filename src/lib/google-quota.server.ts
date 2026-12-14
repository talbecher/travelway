// Server-only: binds the pure quota reservation to the service-role RPC consume_google_quota
// (migration 0021). The user id must come from requireSupabaseAuth's context, never from input.
import { reserveGoogleQuota, type GoogleQuotaKind, type QuotaRpc } from "./google-quota";

const rpc: QuotaRpc = async (args) => {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  // consume_google_quota is not in the generated types yet.
  const db = supabaseAdmin as unknown as {
    rpc: (fn: string, params: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>;
  };
  return db.rpc("consume_google_quota", args);
};

/** Reserve `units` Google requests of `kind` for this user today; false means: do not call Google. */
export function consumeGoogleQuota(userId: string, kind: GoogleQuotaKind, units = 1): Promise<boolean> {
  return reserveGoogleQuota(rpc, userId, kind, units);
}
