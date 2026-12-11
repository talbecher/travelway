import { createFileRoute, Link } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Copy, Download, Loader2, Share2, Star } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useDays, useExpenses, useHotels, useRecs, useTrip } from "@/hooks/use-trip";
import { useActiveTripId } from "@/hooks/use-active-trip";
import { useActiveVersion } from "@/hooks/use-versions";
import { useTodayKey } from "@/hooks/use-today-key";
import { formatMoney, useBaseCurrency } from "@/lib/currency";
import { CATEGORY_COLORS, CATEGORY_LABELS } from "@/lib/constants";
import { shortDayLabel } from "@/lib/budget-daily";
import {
  budgetDiffLabel,
  buildTripSummary,
  dayCountLabel,
  dayStopPoints,
  flightDatesOf,
  formatTripDates,
  summaryShareText,
  type SummaryStop,
  type TripSummary,
} from "@/lib/trip-summary";
import { renderSummaryImage, summaryFileName, summaryStats } from "@/lib/summary-image";
import { canCopyText, canShareFile, downloadFile, isEmbedded, makeFile, shareFile } from "@/lib/file-save";
import { BottomSheet, BottomSheetFooter } from "@/components/BottomSheet";
import { ClientOnly } from "@/components/ClientOnly";
import { MapSkeleton } from "@/components/MapSkeleton";

const categoryLabel = (c: string) => CATEGORY_LABELS[c] ?? c;

// Leaflet touches window: load the map only on the client (ClientOnly + Suspense).
const SummaryMap = lazy(() => import("@/components/summary/SummaryMap"));

export const Route = createFileRoute("/summary")({
  head: () => ({
    meta: [
      { title: "סיכום הטיול | Travel Way" },
      { name: "description", content: "סיכום הטיול: ערים, מקומות, קילומטרים, הכי טובים והוצאות." },
    ],
  }),
  component: SummaryPage,
});

type EntryRow = SummaryStop & { display_order: number | null; created_at: string | null };

/** Every stop of the active trip + version with the fields the read-time location needs. Read-only. */
function useTripStops() {
  const tripId = useActiveTripId();
  const { version } = useActiveVersion(tripId);
  return useQuery({
    // Shares the ["day-entries-summary", tripId, versionId] prefix so itinerary edits refresh it.
    queryKey: ["day-entries-summary", tripId, version?.id ?? null, "trip-summary"],
    enabled: !!tripId && !!version?.id,
    queryFn: async (): Promise<Record<string, EntryRow[]>> => {
      const PAGE = 1000;
      const map: Record<string, EntryRow[]> = {};
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from("day_entries")
          .select(
            "id, day_id, entry_type, title, location_name, latitude, longitude, google_maps_url, linked_recommendation_id, linked_hotel_id, display_order, created_at, recommendations(latitude, longitude, google_maps_url), itinerary_days!inner(trip_id, version_id)",
          )
          .eq("itinerary_days.trip_id", tripId)
          .eq("itinerary_days.version_id", version!.id)
          .order("display_order")
          .order("created_at")
          .order("id")
          .range(from, from + PAGE - 1);
        if (error) throw error;
        const rows = (data ?? []) as unknown as EntryRow[];
        for (const e of rows) (map[e.day_id] ||= []).push(e);
        if (rows.length < PAGE) break;
      }
      return map;
    },
  });
}

function SummaryPage() {
  const tripQ = useTrip();
  const daysQ = useDays();
  const recsQ = useRecs();
  const hotelsQ = useHotels();
  const expensesQ = useExpenses();
  const stopsQ = useTripStops();
  const today = useTodayKey();
  const currency = useBaseCurrency();
  const [shareOpen, setShareOpen] = useState(false);

  const trip = tripQ.data;
  const days = daysQ.data;
  const stops = stopsQ.data;
  const recs = recsQ.data;
  const hotels = hotelsQ.data;
  const expenses = expensesQ.data;

  const summary = useMemo<TripSummary | null>(() => {
    if (!trip) return null;
    const d = days ?? [];
    const entries = stops ?? {};
    const r = recs ?? [];
    return buildTripSummary({
      trip,
      days: d,
      pointsByDayId: dayStopPoints(d, entries, r, hotels ?? []),
      flightDates: flightDatesOf(d, entries),
      recs: r,
      expenses: expenses ?? [],
      today,
    });
  }, [trip, days, stops, recs, hotels, expenses, today]);

  const loading = tripQ.isLoading || daysQ.isLoading || recsQ.isLoading || expensesQ.isLoading || (stopsQ.isLoading && stopsQ.fetchStatus === "fetching");
  if (loading) return <SummarySkeleton />;
  if (!trip || !summary) {
    return (
      <div className="pt-16 text-center space-y-3">
        <p className="text-sm text-muted-foreground">אין טיול פעיל.</p>
        <Link to="/" className="inline-flex min-h-11 items-center text-sm font-medium text-[color:var(--accent)]">לדף הבית</Link>
      </div>
    );
  }

  const money = (n: number) => formatMoney(Math.round(n), currency);

  return (
    <div className="summary-page mx-auto flex w-full max-w-[620px] flex-col gap-3 pb-28 pt-3" data-testid="summary-page">
      <SummaryHero summary={summary} />

      {summary.phase === "before" || summary.phase === "unknown" ? (
        <section className="rounded-2xl bg-card p-5 text-center shadow-sm" data-testid="summary-empty">
          <div className="text-3xl" aria-hidden>🗺️</div>
          <p className="mt-2 text-base font-medium">הסיכום יהיה זמין בסוף הטיול</p>
          <p className="mt-1 text-xs text-muted-foreground">כאן יופיעו הערים, המקומות שביקרתם, הקילומטרים וההוצאות.</p>
        </section>
      ) : (
        <>
          <StatsGrid summary={summary} />

          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() => setShareOpen(true)}
              data-testid="summary-share"
              className="h-12 min-h-11 w-full rounded-full bg-[color:var(--accent)] text-[15px] font-semibold text-[color:var(--accent-foreground)] inline-flex items-center justify-center gap-2 shadow-sm"
            >
              <Share2 size={18} aria-hidden />
              שתף סיכום
            </button>
          </div>

          <SummaryMapCard summary={summary} />
          <BestSection summary={summary} />
          <CitiesSection summary={summary} money={money} />
          <MoneyCard summary={summary} money={money} />
        </>
      )}

      <BottomSheet open={shareOpen} onOpenChange={setShareOpen} title="שיתוף הסיכום" handleOnly>
        {shareOpen && <SharePreview summary={summary} money={money} onDone={() => setShareOpen(false)} />}
      </BottomSheet>
    </div>
  );
}

function SummaryHero({ summary: s }: { summary: TripSummary }) {
  // The photo is only a background: when it fails to load, the gradient stays.
  const [photoOk, setPhotoOk] = useState(true);
  useEffect(() => setPhotoOk(true), [s.heroPhoto]);
  const photo = s.heroPhoto && photoOk ? s.heroPhoto : null;
  const dates = formatTripDates(s.start, s.end);
  return (
    <section
      className="relative overflow-hidden rounded-3xl text-white shadow-sm"
      style={{ background: "linear-gradient(135deg, var(--accent), #9E3A2B)" }}
      data-testid="summary-hero"
    >
      {photo && (
        <img src={photo} alt="" aria-hidden className="absolute inset-0 h-full w-full object-cover" onError={() => setPhotoOk(false)} />
      )}
      <div className="absolute inset-0" style={{ background: "linear-gradient(180deg, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.65) 100%)" }} />
      <div className="relative flex min-h-[200px] flex-col justify-end gap-1 p-5">
        <p className="text-[12px] font-medium opacity-90">
          {s.phase === "during" ? `סיכום עד עכשיו · יום ${s.daysCounted} מתוך ${s.tripDays}` : s.phase === "after" ? "הטיול הסתיים 🎉" : "סיכום הטיול"}
        </p>
        <h1 className="text-[26px] font-bold leading-tight break-words">{s.title}</h1>
        <p className="text-[14px] opacity-95">
          {[s.destination, dates ? <bdi key="d" dir="ltr">{dates}</bdi> : null, dayCountLabel(s.tripDays)]
            .filter(Boolean)
            .flatMap((x, i) => (i > 0 ? [" · ", x] : [x]))}
        </p>
      </div>
    </section>
  );
}

function StatsGrid({ summary }: { summary: TripSummary }) {
  return (
    <section className="grid grid-cols-2 gap-2" aria-label="במספרים" data-testid="summary-stats">
      {summaryStats(summary).map((st) => (
        <div key={st.label} className="rounded-2xl bg-card px-3 py-3.5 text-center shadow-sm">
          <div dir="ltr" className="text-[30px] font-bold leading-none tabular-nums text-[color:var(--accent)]">{st.value}</div>
          <div className="mt-1.5 text-[12px] text-muted-foreground">{st.label}</div>
        </div>
      ))}
    </section>
  );
}

function SummaryMapCard({ summary: s }: { summary: TripSummary }) {
  const hasPoints = s.route.some((r) => r.center) || s.visited.some((v) => v.point);
  if (!hasPoints) return null;
  return (
    <section className="overflow-hidden rounded-2xl bg-card shadow-sm" aria-label="מפת הטיול">
      <div className="h-72 w-full">
        <ClientOnly fallback={<MapSkeleton />}>
          <Suspense fallback={<MapSkeleton />}>
            <SummaryMap route={s.route} places={s.visited.map((v) => ({ id: v.id, name: v.name, point: v.point }))} />
          </Suspense>
        </ClientOnly>
      </div>
    </section>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`${value} מתוך 5 כוכבים`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <Star key={i} size={14} aria-hidden className={i < value ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40"} />
      ))}
    </span>
  );
}

function BestSection({ summary: s }: { summary: TripSummary }) {
  return (
    <section aria-labelledby="best-h" data-testid="summary-best">
      <h2 id="best-h" className="mb-2 mt-1 text-[18px] font-semibold">הכי טובים</h2>
      {s.best.length === 0 ? (
        <p className="rounded-2xl bg-card p-4 text-sm text-muted-foreground shadow-sm">עוד לא דירגתם מקומות שביקרתם. דרגו מעמוד ההמלצות והם יופיעו כאן.</p>
      ) : (
        <ol className="flex flex-col gap-2">
          {s.best.map((b, i) => (
            <li key={b.id} className="rounded-2xl bg-card p-3.5 shadow-sm">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[color:var(--accent)]/12 text-[13px] font-bold text-[color:var(--accent)]">{i + 1}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 truncate text-[15px] font-semibold">{b.name}</span>
                    <Stars value={b.rating ?? 0} />
                  </div>
                  {b.review && <p className="mt-1 line-clamp-2 text-[13px] leading-snug text-foreground/85">{b.review}</p>}
                  {b.city && <p className="mt-1 text-[12px] text-muted-foreground">{b.city}</p>}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function CitiesSection({ summary: s, money }: { summary: TripSummary; money: (n: number) => string }) {
  if (s.cities.length === 0) return null;
  return (
    <section aria-labelledby="cities-h" data-testid="summary-cities">
      <h2 id="cities-h" className="mb-2 mt-1 text-[18px] font-semibold">עיר אחרי עיר</h2>
      <ol className="flex flex-col gap-2">
        {s.cities.map((c, i) => (
          <li key={c.name} className="rounded-2xl bg-card p-3.5 shadow-sm">
            <div className="flex items-center gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[color:var(--accent)] text-[13px] font-bold text-white">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate text-[16px] font-semibold">{c.name}</span>
              <span className="shrink-0 text-[12px] text-muted-foreground">{dayCountLabel(c.days)}</span>
            </div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
              <span>📍 {c.visitedCount === 1 ? "מקום אחד" : `${c.visitedCount} מקומות`}</span>
              {c.avgPerDay != null && <span>💰 <bdi>{money(c.avgPerDay)}</bdi> ליום</span>}
            </div>
            {c.topNames.length > 0 && <p className="mt-1 truncate text-[12px] text-muted-foreground">{c.topNames.join(" · ")}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}

function MoneyCard({ summary: s, money }: { summary: TripSummary; money: (n: number) => string }) {
  const m = s.money;
  const diff = budgetDiffLabel(m, s.phase, money);
  return (
    <section aria-labelledby="money-h" data-testid="summary-money">
      <h2 id="money-h" className="mb-2 mt-1 text-[18px] font-semibold">כסף</h2>
      <div className="rounded-2xl bg-card p-4 shadow-sm">
        {m.total <= 0 ? (
          <p className="text-sm text-muted-foreground">לא נרשמו הוצאות.</p>
        ) : (
          <>
            <div className="flex items-end justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[12px] text-muted-foreground">סה״כ</p>
                <p className="text-[26px] font-bold leading-tight tabular-nums"><bdi>{money(m.total)}</bdi></p>
              </div>
              {m.avgPerDay != null && (
                <div className="text-left">
                  <p className="text-[12px] text-muted-foreground">ממוצע ליום</p>
                  <p className="text-[17px] font-semibold tabular-nums"><bdi>{money(m.avgPerDay)}</bdi></p>
                </div>
              )}
            </div>
            {diff && (
              <p
                className={`mt-2 rounded-xl px-3 py-2 text-[13px] font-medium ${m.budgetDiff?.kind === "over" ? "bg-destructive/10 text-destructive" : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"}`}
                data-testid="summary-budget-diff"
              >
                {diff}
              </p>
            )}
            {m.priciestDay && (
              <p className="mt-3 text-[13px]">
                <span className="text-muted-foreground">היום היקר: </span>
                <bdi dir="ltr">{shortDayLabel(m.priciestDay.date)}</bdi>
                {m.priciestDay.city ? ` · ${m.priciestDay.city}` : ""} · <bdi>{money(m.priciestDay.total)}</bdi>
              </p>
            )}
            {m.topCategories.length > 0 && (
              <div className="mt-3 space-y-2">
                {m.topCategories.map((c) => (
                  <div key={c.category}>
                    <div className="flex items-baseline justify-between text-[13px]">
                      <span>{categoryLabel(c.category)}</span>
                      <span className="tabular-nums text-muted-foreground">{c.pct}%</span>
                    </div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full" style={{ width: `${Math.max(2, c.pct)}%`, background: CATEGORY_COLORS[c.category] ?? "var(--chart-6)" }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

type Built = { url: string; blob: Blob; file: File | null; canShare: boolean };

/** Draws the share image once per opening, shows it, then shares / saves it. Read-only. */
function SharePreview({ summary, money, onDone }: { summary: TripSummary; money: (n: number) => string; onDone: () => void }) {
  const [built, setBuilt] = useState<Built | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [embedded] = useState(isEmbedded);
  const canCopy = canCopyText();

  useEffect(() => {
    let alive = true;
    let url: string | null = null;
    const theme = document.documentElement.classList.contains("dark") ? "dark" : "light";
    renderSummaryImage(summary, { theme, photoUrl: summary.heroPhoto })
      .then(({ blob }) => {
        if (!alive) return;
        url = URL.createObjectURL(blob);
        const file = makeFile(blob, summaryFileName(summary.title));
        setBuilt({ url, blob, file, canShare: canShareFile(file) });
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [summary]);

  const share = async () => {
    if (!built?.file) return;
    setBusy(true);
    try {
      if ((await shareFile(built.file, summary.title)) === "shared") onDone();
    } catch {
      toast.error("השיתוף לא הצליח. אפשר לשמור את התמונה.");
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    if (!built) return;
    try {
      const name = summaryFileName(summary.title);
      downloadFile(built.blob, name);
      toast.success("התמונה נשמרה");
    } catch {
      toast.error("לא הצלחנו לשמור את התמונה.");
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(summaryShareText(summary, money, categoryLabel));
      toast.success("טקסט הסיכום הועתק");
    } catch {
      toast.error("ההעתקה לא הצליחה.");
    }
  };

  const btn = "h-11 min-h-11 rounded-full px-4 text-sm font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50";
  const primary = "bg-[color:var(--accent)] text-[color:var(--accent-foreground)]";
  const secondary = "border border-border bg-card text-foreground";
  const showShare = !!built?.canShare && !embedded;

  return (
    <div className="flex flex-col items-center gap-3 pb-2" data-testid="summary-share-preview">
      {failed ? (
        <p className="text-sm text-muted-foreground" role="status">לא הצלחנו ליצור את התמונה. אפשר להעתיק את טקסט הסיכום.</p>
      ) : built ? (
        <img
          src={built.url}
          alt="תמונת סיכום הטיול לשיתוף"
          data-testid="summary-share-image"
          className="max-h-[58dvh] w-auto max-w-full rounded-xl border border-border shadow-sm"
        />
      ) : (
        <div className="flex aspect-[4/5] w-2/3 items-center justify-center rounded-xl bg-muted" role="status">
          <Loader2 className="animate-spin text-muted-foreground" aria-label="יוצר תמונה" />
        </div>
      )}
      <BottomSheetFooter>
        <div className="grid grid-cols-2 gap-2">
          {showShare && (
            <button type="button" onClick={share} disabled={busy} data-testid="summary-share-send" className={`${btn} col-span-2 ${primary}`}>
              {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Share2 size={16} aria-hidden />}
              שתף
            </button>
          )}
          <button type="button" onClick={save} disabled={!built} data-testid="summary-share-save" className={`${btn} ${showShare ? secondary : primary} ${canCopy ? "" : "col-span-2"}`}>
            <Download size={16} aria-hidden />
            שמור תמונה
          </button>
          {canCopy && (
            <button type="button" onClick={copy} data-testid="summary-share-copy" className={`${btn} ${secondary}`}>
              <Copy size={16} aria-hidden />
              העתק טקסט
            </button>
          )}
        </div>
      </BottomSheetFooter>
    </div>
  );
}

function SummarySkeleton() {
  return (
    <div className="mx-auto flex w-full max-w-[620px] animate-pulse flex-col gap-3 pt-3" aria-busy="true">
      <div className="h-[200px] rounded-3xl bg-card" />
      <div className="grid grid-cols-2 gap-2">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-20 rounded-2xl bg-card" />)}
      </div>
      <div className="h-72 rounded-2xl bg-card" />
    </div>
  );
}
