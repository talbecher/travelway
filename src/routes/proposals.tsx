import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, ChevronLeft, Inbox, XCircle } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/hooks/use-auth";
import { useActiveTripId } from "@/hooks/use-active-trip";
import { applyPendingProposal, pendingProposalsKey, usePendingProposals } from "@/hooks/use-pending-proposals";
import { listApiTokens } from "@/lib/api-tokens.functions";
import {
  PROPOSAL_HREF, TYPE_LABEL_HE, agoHe, approveInOrder, canApproveInBatch, confirmApproveAllHe, orderForApproval,
  summaryLineHe, type PendingProposal, type RunResult,
} from "@/lib/pending-proposals";

export const Route = createFileRoute("/proposals")({
  head: () => ({
    meta: [
      { title: "הצעות ממתינות · TravelWay" },
      { name: "description", content: "כל ההצעות שהצ׳אט שלח לטיול, במקום אחד" },
      { property: "og:title", content: "הצעות ממתינות · TravelWay" },
      { property: "og:description", content: "כל ההצעות שהצ׳אט שלח לטיול, במקום אחד" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ProposalsPage,
});

function ProposalRow({ p, from }: { p: PendingProposal; from: string }) {
  return (
    <Link
      to={PROPOSAL_HREF[p.type] as "/day-proposals/$id"}
      params={{ id: p.id }}
      className="flex min-h-11 items-center gap-3 rounded-2xl border border-border bg-card p-3 text-sm"
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <p className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <span className="rounded-full bg-muted px-2 py-0.5 text-foreground">{TYPE_LABEL_HE[p.type]}</span>
          {p.when && <span>{p.when}</span>}
        </p>
        <p dir="auto" className="break-words text-start font-semibold [overflow-wrap:anywhere]">{summaryLineHe(p)}</p>
        <p className="text-xs text-muted-foreground">
          {from} · {agoHe(p.created_at, Date.now())}
          {!canApproveInBatch(p) && " · מאשרים בדף ההצעה (צריך קובץ)"}
        </p>
      </div>
      <ChevronLeft className="size-5 shrink-0 text-muted-foreground" aria-hidden />
    </Link>
  );
}

function ProposalsPage() {
  const { user, loading } = useAuth();
  const qc = useQueryClient();
  const tripId = useActiveTripId();
  const q = usePendingProposals(user ? tripId : null);
  const list = useServerFn(listApiTokens);
  const tokens = useQuery({ queryKey: ["api-tokens", user?.id], enabled: !!user, queryFn: () => list() });
  const labels = new Map((tokens.data ?? []).map((t) => [t.id, t.label]));
  const fromHe = (p: PendingProposal) =>
    p.token_id ? labels.get(p.token_id) ?? "חיבור של משתתף אחר" : "חיבור שנמחק";

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [running, setRunning] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<RunResult<PendingProposal> | null>(null);

  const items = orderForApproval(q.data ?? []);
  const batch = items.filter(canApproveInBatch);
  const docsLeft = items.length - batch.length;

  async function approveAll() {
    setConfirmOpen(false);
    // A fixed snapshot: the list refetches while proposals are applied.
    const snapshot = [...batch];
    setResult(null);
    setRunning({ done: 0, total: snapshot.length });
    try {
      const res = await approveInOrder(snapshot, (p) => applyPendingProposal(p, qc), (done, total) => setRunning({ done, total }));
      setResult(res);
    } finally {
      setRunning(null);
      await qc.invalidateQueries({ queryKey: pendingProposalsKey(tripId) });
    }
  }

  if (!user) return <p className="p-6 text-center text-muted-foreground" dir="rtl">{loading ? "טוען…" : "יש להתחבר כדי לראות את ההצעות."}</p>;

  return (
    <div className="mx-auto max-w-xl space-y-4 p-4 pb-28" dir="rtl">
      <header className="space-y-1">
        <h1 className="flex items-center gap-2 text-xl font-bold"><Inbox size={20} /> הצעות ממתינות</h1>
        <p className="text-sm text-muted-foreground">
          מה שהצ׳אט הציע לטיול ועוד לא אושר. שום דבר לא משתנה עד שמאשרים.
        </p>
      </header>

      {result && (
        <section aria-live="polite" className="space-y-2 rounded-2xl border border-border bg-card p-4 text-sm">
          {result.approved.length > 0 && (
            <p className="flex items-start gap-2 font-semibold">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              {result.approved.length === 1 ? "הצעה אחת אושרה" : `${result.approved.length} הצעות אושרו`}:{" "}
              {result.approved.map((p) => TYPE_LABEL_HE[p.type] + (p.when ? ` (${p.when})` : "")).join(", ")}
            </p>
          )}
          {result.failed ? (
            <div className="space-y-1">
              <p className="flex items-start gap-2 font-semibold text-destructive">
                <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                לא אושרה: {TYPE_LABEL_HE[result.failed.item.type]}{result.failed.item.when ? ` (${result.failed.item.when})` : ""}
              </p>
              <p>{result.failed.reason}</p>
              {result.notTried.length > 0 && (
                <p className="text-muted-foreground">
                  עצרנו כאן. {result.notTried.length === 1 ? "הצעה אחת נוספת לא נבדקה" : `${result.notTried.length} הצעות נוספות לא נבדקו`} ונשארו ממתינות.
                </p>
              )}
              <Link to={PROPOSAL_HREF[result.failed.item.type] as "/day-proposals/$id"} params={{ id: result.failed.item.id }}
                className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-2">
                פתחו את ההצעה
              </Link>
            </div>
          ) : (
            result.approved.length > 0 && <p className="text-muted-foreground">הכול אושר.</p>
          )}
        </section>
      )}

      {q.isLoading ? (
        <p className="p-6 text-center text-muted-foreground">טוען…</p>
      ) : q.isError ? (
        <div className="space-y-3 p-6 text-center">
          <p className="text-muted-foreground">טעינת ההצעות נכשלה.</p>
          <button type="button" className="h-11 rounded-lg border border-border px-4" onClick={() => q.refetch()}>נסו שוב</button>
        </div>
      ) : items.length === 0 ? (
        <p className="rounded-2xl bg-muted p-6 text-center text-sm text-muted-foreground">אין הצעות ממתינות לטיול הזה.</p>
      ) : (
        <>
          {batch.length > 0 && (
            <button
              type="button"
              disabled={!!running}
              onClick={() => setConfirmOpen(true)}
              className="h-12 w-full rounded-xl bg-primary font-semibold text-primary-foreground disabled:opacity-60"
            >
              {running ? `מאשר… ${running.done}/${running.total}` : `אשר הכול (${batch.length})`}
            </button>
          )}
          {docsLeft > 0 && (
            <p className="text-xs text-muted-foreground">
              {docsLeft === 1 ? "הצעת מסמך אחת לא נכללת" : `${docsLeft} הצעות מסמך לא נכללות`} ב״אשר הכול״: צריך לבחור לה קובץ בדף ההצעה.
            </p>
          )}
          <ul className="space-y-2">
            {items.map((p) => (
              <li key={`${p.type}:${p.id}`}><ProposalRow p={p} from={fromHe(p)} /></li>
            ))}
          </ul>
        </>
      )}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>{confirmApproveAllHe(batch.length)}</AlertDialogTitle>
            <AlertDialogDescription>
              ההצעות יאושרו לפי הסדר, מהישנה לחדשה. אם אחת לא תאושר, נעצור ונראה למה.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="h-11">ביטול</AlertDialogCancel>
            <AlertDialogAction className="h-11" onClick={approveAll}>אשר הכול</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
