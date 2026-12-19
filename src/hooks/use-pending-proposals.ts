import { useQuery, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { resortDayByTime } from "@/lib/day-entry-insert";
import {
  outcomeFromStatus,
  reasonHe,
  summarizeDay,
  summarizeDocument,
  summarizeOps,
  type ApplyOutcome,
  type PendingProposal,
  type ProposalType,
} from "@/lib/pending-proposals";

type J = Record<string, unknown>;
type Candidate = { type: ProposalType; id: string; created_at: string; token_id: string | null };

const VIEW_RPC: Record<ProposalType, string> = {
  day: "get_day_proposal_view",
  itinerary: "get_item_proposal_view",
  expenses: "get_item_proposal_view",
  checklist: "get_checklist_proposal_view",
  document: "get_document_proposal_view",
};

async function readView(type: ProposalType, id: string): Promise<J> {
  const { data, error } = await supabase.rpc(VIEW_RPC[type] as never, { _id: id } as never);
  if (error) throw error;
  return (data ?? {}) as J;
}

/**
 * Candidates come from the four proposal tables (members may read them under RLS). Their stored
 * status is not the truth for day proposals (an applied one stays 'pending'), so each candidate's
 * view decides; only state 'pending' is kept.
 */
export async function fetchPendingProposals(tripId: string): Promise<PendingProposal[]> {
  const now = new Date().toISOString();
  const base = (t: "day_replace_proposals" | "checklist_proposals" | "document_proposals") =>
    supabase.from(t).select("id,created_at,token_id").eq("trip_id", tripId).eq("status", "pending").gt("expires_at", now);
  const [day, item, check, doc] = await Promise.all([
    base("day_replace_proposals"),
    supabase.from("item_proposals").select("id,created_at,token_id,kind").eq("trip_id", tripId).eq("status", "pending").gt("expires_at", now),
    base("checklist_proposals"),
    base("document_proposals"),
  ]);
  for (const r of [day, item, check, doc]) if (r.error) throw r.error;
  const cands: Candidate[] = [
    ...(day.data ?? []).map((r) => ({ type: "day" as const, ...r })),
    ...(item.data ?? []).map((r) => ({ type: (r.kind === "expenses" ? "expenses" : "itinerary") as ProposalType, id: r.id, created_at: r.created_at, token_id: r.token_id })),
    ...(check.data ?? []).map((r) => ({ type: "checklist" as const, ...r })),
    ...(doc.data ?? []).map((r) => ({ type: "document" as const, ...r })),
  ];
  const views = await Promise.all(cands.map((c) => readView(c.type, c.id).catch(() => null)));
  const out: PendingProposal[] = [];
  cands.forEach((c, i) => {
    const v = views[i];
    if (!v || v.state !== "pending") return;
    const sum = c.type === "day" ? summarizeDay(v) : c.type === "document" ? summarizeDocument(v) : summarizeOps(v);
    out.push({ type: c.type, id: c.id, created_at: c.created_at, token_id: c.token_id, ...sum });
  });
  return out;
}

export const pendingProposalsKey = (tripId: string) => ["pending-proposals", tripId] as const;

/** Shared by the inbox page, the "אחר" menu badge and the home screen badge. */
export function usePendingProposals(tripId: string | null | undefined) {
  return useQuery({
    queryKey: pendingProposalsKey(tripId ?? ""),
    enabled: !!tripId,
    staleTime: 30_000,
    queryFn: () => fetchPendingProposals(tripId as string),
  });
}

const stateOutcome = (state: unknown): ApplyOutcome | null =>
  state === "pending" ? null : state === "applied" ? { ok: true } : { ok: false, reason: reasonHe(String(state ?? "not_pending")) };

async function resortDays(dayIds: string[]): Promise<void> {
  // The proposal is already applied; a failed resort must not count as a failed approval.
  for (const d of dayIds) await resortDayByTime(d).catch(() => undefined);
}

/**
 * Approves one proposal exactly as its own page does: a fresh view, then the same apply RPC with
 * the values that view shows. Duplicates are never accepted here (they need a choice on the page).
 */
export async function applyPendingProposal(p: PendingProposal, qc: QueryClient): Promise<ApplyOutcome> {
  if (p.type === "document") return { ok: false, reason: "מסמך צריך קובץ, ולכן מאשרים אותו בדף ההצעה." };
  const v = await readView(p.type, p.id);
  const early = stateOutcome(v.state);
  if (early) return early;

  if (p.type === "day") {
    const cur = (v.current ?? {}) as J;
    if (v.fingerprint !== cur.fingerprint) return { ok: false, reason: reasonHe("day_changed") };
    const { data, error } = await supabase.rpc("apply_day_proposal" as never, { _id: p.id, _seen_fingerprint: v.fingerprint } as never);
    if (error) throw error;
    const out = outcomeFromStatus((data as { status?: string } | null)?.status);
    if (out.ok && typeof v.day_id === "string") {
      await resortDays([v.day_id]);
      await qc.invalidateQueries({ queryKey: ["day-entries", v.day_id] });
      await qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
    }
    return out;
  }

  const fn = p.type === "checklist" ? "apply_checklist_proposal" : "apply_item_proposal";
  const { data, error } = await supabase.rpc(fn as never, { _id: p.id, _seen_hash: v.seen_hash, _accept_duplicates: [] } as never);
  if (error) throw error;
  const out = outcomeFromStatus((data as { status?: string } | null)?.status);
  if (out.ok) {
    if (p.type === "itinerary") await resortDays(summarizeOps(v).dayIds);
    if (p.type === "checklist") await qc.invalidateQueries({ queryKey: ["checklist"] });
    else await qc.invalidateQueries();
  }
  return out;
}
