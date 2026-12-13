import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Check, CheckCheck, ChevronDown, Loader2, Star, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useTripSummaryData } from "@/hooks/use-trip-summary";
import { assertOnline } from "@/hooks/use-online";
import { showUndoToast } from "@/components/DataGuard";
import { RatingSheet } from "@/components/RatingSheet";
import { updateWithUndo } from "@/lib/undo-write";
import { shortDayLabel } from "@/lib/budget-daily";
import {
  createVisitedRecommendation,
  deleteRecommendation,
  markRecommendationVisited,
  restoreRecommendationStatus,
  setStopLinkedRecommendation,
} from "@/lib/recommendations";
import { buildReviewDays, reviewCount, splitReviewLevels, type TripVisit, type VisitSource } from "@/lib/trip-visits";
import { closeSteps, nearbyItem, runAll, type CloseItem, type TripCloseApi } from "@/lib/trip-close";

export const Route = createFileRoute("/summary_/review")({
  head: () => ({
    meta: [
      { title: "סגירת טיול | Travel Way" },
      { name: "description", content: "השלימו מה עשיתם בטיול: סמנו מקומות שביקרתם, שלא הגעתם אליהם, ודרגו." },
    ],
  }),
  component: ReviewPage,
});

const SOURCE_LABEL: Record<VisitSource, string> = { rec: "המלצה", stop: "במסלול", expense: "הוצאה" };

/** The database writes of ✓, through the existing helpers (trip-close sequences them). */
function useCloseApi(tripId: string): TripCloseApi {
  return useMemo(
    () => ({
      markVisited: markRecommendationVisited,
      restoreStatus: restoreRecommendationStatus,
      linkStop: setStopLinkedRecommendation,
      linkExpense: async (expenseId, recId) => {
        const { error } = await supabase.from("expenses").update({ linked_recommendation_id: recId }).eq("id", expenseId);
        if (error) throw error;
      },
      create: (draft) => createVisitedRecommendation(draft, tripId),
      remove: deleteRecommendation,
    }),
    [tripId],
  );
}

type Rating = { recId: string; recName: string; rating?: number; review?: string };

function ReviewPage() {
  const { tripId, trip, summary, loading, recs, pointsByDayId, local } = useTripSummaryData();
  const qc = useQueryClient();
  const api = useCloseApi(tripId);
  const [busy, setBusy] = useState<string | null>(null);
  const [rating, setRating] = useState<Rating | null>(null);
  // Days whose "saved near the route" list is open (closed by default).
  const [openFar, setOpenFar] = useState<ReadonlySet<string>>(new Set());

  const days = useMemo(
    () => (summary ? buildReviewDays({ visits: summary.visits, days: summary.countedDays, pointsByDayId, recs }) : []),
    [summary, pointsByDayId, recs],
  );
  const cityOf = useMemo(() => new Map((summary?.countedDays ?? []).map((d) => [d.date, d.city] as const)), [summary]);
  const total = reviewCount(days);
  const levels = useMemo(() => splitReviewLevels(days, new Set((summary?.countedDays ?? []).map((d) => d.date))), [days, summary]);
  const levelOf = useMemo(() => new Map(levels.map((l) => [l.dayId, l] as const)), [levels]);
  const certainAll = useMemo(() => levels.flatMap((l) => l.certain), [levels]);
  const likelyAll = useMemo(() => levels.flatMap((l) => l.likely), [levels]);
  const farTotal = levels.reduce((n, l) => n + l.far.length, 0);

  const refresh = () => {
    for (const key of ["recs", "linked-recs", "day-entries", "day-entries-summary", "expenses"]) qc.invalidateQueries({ queryKey: [key] });
  };

  /** One action at a time; returns undefined when it did not run. */
  const guarded = async <T,>(key: string, fn: () => Promise<T>): Promise<T | undefined> => {
    if (busy || !assertOnline()) return undefined;
    setBusy(key);
    try {
      return await fn();
    } catch (e) {
      toast.error(e instanceof Error ? `השמירה נכשלה: ${e.message}` : "השמירה נכשלה");
      return undefined;
    } finally {
      setBusy(null);
    }
  };

  const visit = (item: CloseItem) =>
    guarded(`v:${item.key}`, async () => {
      const steps = closeSteps(item, { city: (item.date && cityOf.get(item.date)) || item.rec?.city || null }, api);
      if (!steps) throw new Error("אין מה לסמן");
      const rec = await steps.write();
      refresh();
      showUndoToast(`סומן שביקרתם: ${item.name}`, steps.undo, { onUndone: refresh });
      return rec;
    });

  const skip = (item: CloseItem) =>
    guarded(`x:${item.key}`, async () => {
      const rec = item.rec;
      if (rec) {
        const res = await updateWithUndo("recommendations", rec.id, { status: rec.status }, { status: "skipped" });
        refresh();
        showUndoToast(`${item.name} · לא היינו`, res.undo, { onUndone: refresh });
        return;
      }
      // No recommendation: "לא נספר" on this device only (no stop or expense is changed).
      const stopIds = item.stops.map((s) => s.id);
      const expenseIds = item.expenses.map((x) => x.id);
      local.setExcluded("stops", stopIds, true);
      local.setExcluded("expenses", expenseIds, true);
      showUndoToast(`${item.name} · לא נספר בסיכום`, async () => {
        local.setExcluded("stops", stopIds, false);
        local.setExcluded("expenses", expenseIds, false);
      });
    });

  const rate = async (item: CloseItem) => {
    const rec = await visit(item);
    if (rec) setRating({ recId: rec.id, recName: rec.name, rating: rec.rating ?? undefined, review: rec.review ?? undefined });
  };

  /** ✓ for several places in order (a day, the certain ones, the likely ones): one undo, stops at the first failure. */
  const markItems = (key: string, items: readonly TripVisit[]) =>
    guarded(key, async () => {
      const list = items.flatMap((it) => {
        const s = closeSteps(it, { city: (it.date && cityOf.get(it.date)) || it.rec?.city || null }, api);
        return s ? [s] : [];
      });
      const res = await runAll(list);
      if (res.done > 0) {
        refresh();
        showUndoToast(res.done === 1 ? "סומן מקום אחד" : `סומנו ${res.done} מקומות`, res.undo, { onUndone: refresh });
      }
      if (res.error) throw res.error;
    });

  const markDay = (dayId: string, items: readonly TripVisit[]) => markItems(`d:${dayId}`, items);

  if (loading) {
    return (
      <div className="flex justify-center pt-16" role="status">
        <Loader2 className="animate-spin text-muted-foreground" aria-label="טוען" />
      </div>
    );
  }
  if (!trip || !summary) {
    return (
      <div className="pt-16 text-center space-y-3">
        <p className="text-sm text-muted-foreground">אין טיול פעיל.</p>
        <Link to="/" className="inline-flex min-h-11 items-center text-sm font-medium text-[color:var(--accent)]">לדף הבית</Link>
      </div>
    );
  }

  const shown = days.filter((d) => d.pending.length > 0 || d.nearby.length > 0);

  return (
    <div className="mx-auto flex w-full max-w-[620px] flex-col gap-3 pb-28 pt-3" data-testid="review-page">
      <header className="flex items-center gap-2">
        <Link
          to="/summary"
          aria-label="חזרה לסיכום"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-card shadow-sm"
        >
          <ArrowRight size={20} aria-hidden />
        </Link>
        <div className="min-w-0">
          <h1 className="text-[20px] font-bold leading-tight">סגירת טיול</h1>
          <p className="text-[12px] text-muted-foreground" data-testid="review-count">
            {total > 0
              ? `${total - farTotal} פריטים לבדיקה${farTotal > 0 ? ` · ${farTotal} שמורים לא חובה` : ""} · ✓ ביקרנו · ✗ לא היינו · ⭐ דירוג`
              : "אין פריטים לבדיקה"}
          </p>
        </div>
      </header>

      {certainAll.length > 0 && (
        <section className="flex items-center gap-2 rounded-2xl bg-card p-3 shadow-sm" data-testid="review-certain">
          <p className="min-w-0 flex-1 text-[14px] font-medium">{certainAll.length} מקומות מאושרים</p>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => void markItems("c:all", certainAll)}
            data-testid="review-certain-all"
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-emerald-600 px-4 text-[13px] font-medium text-white disabled:opacity-50 dark:bg-emerald-500"
          >
            {busy === "c:all" ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <Check size={16} aria-hidden />}
            אשר ✓
          </button>
        </section>
      )}

      {likelyAll.length > 0 && (
        <section className="flex items-center gap-2 rounded-2xl bg-card p-3 shadow-sm" data-testid="review-likely">
          <p className="min-w-0 flex-1 text-[14px] font-medium">{likelyAll.length} מקומות מהמסלול שעבר</p>
          <button
            type="button"
            disabled={!!busy}
            onClick={() => void markItems("t:all", likelyAll)}
            data-testid="review-likely-all"
            className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-border px-3 text-[13px] font-medium disabled:opacity-50"
          >
            {busy === "t:all" ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <CheckCheck size={16} aria-hidden />}
            סמן את כל הטיול ✓
          </button>
        </section>
      )}

      {shown.length === 0 ? (
        <section className="rounded-2xl bg-card p-5 text-center shadow-sm" data-testid="review-empty">
          <div className="text-3xl" aria-hidden>🎉</div>
          <p className="mt-2 text-base font-medium">הכול מסומן</p>
          <Link to="/summary" className="mt-2 inline-flex min-h-11 items-center text-sm font-medium text-[color:var(--accent)]">חזרה לסיכום</Link>
        </section>
      ) : (
        shown.map((d) => {
          const city = cityOf.get(d.date);
          const lv = levelOf.get(d.dayId);
          const certainKeys = new Set((lv?.certain ?? []).map((v) => v.key));
          const farOpen = openFar.has(d.dayId);
          return (
            <section key={d.dayId} className="rounded-2xl bg-card p-3 shadow-sm" aria-label={`יום ${shortDayLabel(d.date)}`} data-testid="review-day">
              <div className="flex items-center gap-2">
                <h2 className="min-w-0 flex-1 truncate text-[16px] font-semibold">
                  <bdi dir="ltr">{shortDayLabel(d.date)}</bdi>
                  {city ? ` · ${city}` : ""}
                </h2>
                {d.pending.length > 0 && (
                  <button
                    type="button"
                    disabled={!!busy}
                    onClick={() => void markDay(d.dayId, d.pending)}
                    data-testid="review-day-all"
                    className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-border px-3 text-[13px] font-medium disabled:opacity-50"
                  >
                    {busy === `d:${d.dayId}` ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <CheckCheck size={16} aria-hidden />}
                    סמן את כל היום ✓
                  </button>
                )}
              </div>
              {d.pending.length > 0 && (
                <ul className="mt-1 divide-y divide-border">
                  {d.pending.map((it) => (
                    <ReviewRow
                      key={it.key}
                      name={it.name}
                      detail={`${certainKeys.has(it.key) ? "מאושר · " : ""}${it.sources.map((s) => SOURCE_LABEL[s]).join(" · ")}`}
                      busy={busy}
                      itemKey={it.key}
                      onVisit={() => void visit(it)}
                      onSkip={() => void skip(it)}
                      onRate={() => void rate(it)}
                      skipLabel={it.rec ? "לא היינו" : "לא נספר"}
                    />
                  ))}
                </ul>
              )}
              {d.nearby.length > 0 && (
                <>
                  <button
                    type="button"
                    aria-expanded={farOpen}
                    onClick={() =>
                      setOpenFar((cur) => {
                        const next = new Set(cur);
                        if (next.has(d.dayId)) next.delete(d.dayId);
                        else next.add(d.dayId);
                        return next;
                      })
                    }
                    data-testid="review-far-toggle"
                    className="mt-3 flex min-h-11 w-full items-center gap-2 text-start text-[12px] font-medium text-muted-foreground"
                  >
                    <span className="min-w-0 flex-1">שמורים ליד המסלול · לא חובה ({d.nearby.length})</span>
                    <ChevronDown size={16} aria-hidden className={farOpen ? "rotate-180" : ""} />
                  </button>
                  {farOpen && (
                  <ul className="divide-y divide-border" data-testid="review-far-list">
                    {d.nearby.map(({ rec, km }) => {
                      const it = nearbyItem(rec, d.date);
                      return (
                        <ReviewRow
                          key={it.key}
                          name={rec.name}
                          detail={`שמור · ${Math.max(10, Math.round((km * 1000) / 10) * 10)} מ׳ מתחנה`}
                          busy={busy}
                          itemKey={it.key}
                          onVisit={() => void visit(it)}
                          onSkip={() => void skip(it)}
                          onRate={() => void rate(it)}
                          skipLabel="לא היינו"
                        />
                      );
                    })}
                  </ul>
                  )}
                </>
              )}
            </section>
          );
        })
      )}

      {rating && (
        <RatingSheet
          recId={rating.recId}
          recName={rating.recName}
          initialRating={rating.rating}
          initialReview={rating.review}
          onClose={() => {
            setRating(null);
            refresh();
          }}
        />
      )}
    </div>
  );
}

function ReviewRow({
  name,
  detail,
  busy,
  itemKey,
  onVisit,
  onSkip,
  onRate,
  skipLabel,
}: {
  name: string;
  detail: string;
  busy: string | null;
  itemKey: string;
  onVisit: () => void;
  onSkip: () => void;
  onRate: () => void;
  skipLabel: string;
}) {
  const btn = "inline-flex h-11 w-11 items-center justify-center rounded-full border disabled:opacity-40";
  const working = busy === `v:${itemKey}` || busy === `x:${itemKey}`;
  return (
    <li className="flex items-center gap-2 py-2" data-testid="review-item">
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium">{name}</p>
        <p className="truncate text-[12px] text-muted-foreground">{detail}</p>
      </div>
      {working && <Loader2 size={16} className="animate-spin text-muted-foreground" aria-hidden />}
      <button type="button" disabled={!!busy} onClick={onRate} aria-label={`דרגו את ${name}`} data-testid="review-rate" className={`${btn} border-border text-amber-500`}>
        <Star size={18} aria-hidden />
      </button>
      <button type="button" disabled={!!busy} onClick={onSkip} aria-label={`${skipLabel}: ${name}`} data-testid="review-skip" className={`${btn} border-border text-muted-foreground`}>
        <X size={18} aria-hidden />
      </button>
      <button
        type="button"
        disabled={!!busy}
        onClick={onVisit}
        aria-label={`ביקרנו ב${name}`}
        data-testid="review-visit"
        className={`${btn} border-transparent bg-emerald-600 text-white dark:bg-emerald-500`}
      >
        <Check size={18} aria-hidden />
      </button>
    </li>
  );
}
