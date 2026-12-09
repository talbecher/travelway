import { useMemo, useState, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { BottomSheet } from "@/components/BottomSheet";
import { useDays } from "@/hooks/use-trip";
import { useActiveTripId } from "@/hooks/use-active-trip";
import { useActiveVersion } from "@/hooks/use-versions";
import { formatMoney } from "@/lib/currency";
import { todayLocal } from "@/lib/format";
import { CATEGORY_LABELS, CATEGORY_COLORS } from "@/lib/constants";
import {
  amountTone,
  barPercent,
  buildTripDays,
  categoriesPresent,
  categoryAmounts,
  categoryTotals,
  cityBreakdown,
  computeOutlook,
  hebrewWeekday,
  prepaidExpenses,
  shortDayLabel,
  targetDiff,
  type CategoryStat,
  type CityStat,
  type DailyExpenseInput,
  type PrepaidGroup,
  type TripDay,
} from "@/lib/budget-daily";
import { budgetCopy, type CopyStatus } from "@/lib/budget-copy";

export type OverviewExpense = DailyExpenseInput & { id: string; amount_ils: number };

type Tab = "days" | "categories" | "cities";
type SheetKey =
  | { kind: "day"; date: string }
  | { kind: "category"; category: string }
  | { kind: "city"; city: string }
  | { kind: "prepaid" };

type Props<T extends OverviewExpense> = {
  expenses: T[];
  startDate: string | null | undefined;
  endDate: string | null | undefined;
  /** trips.destination_country — a day labelled only with it is not a city day. */
  country: string | null | undefined;
  budget: number;
  currency: string;
  /** The page's expense row; tapping it opens the existing edit sheet. */
  renderExpense: (e: T) => ReactNode;
  /** Shown in place of the tabs and list when there are no expenses. */
  empty: ReactNode;
};

const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS);
const OTHER_CATEGORY = "other";
const catColor = (c: string) => CATEGORY_COLORS[c] ?? "var(--chart-6)";
const catLabel = (c: string) => CATEGORY_LABELS[c] ?? c;
/** Page amounts are whole shekels; single expense rows keep agorot. */
const whole = (n: number, currency: string) => formatMoney(Math.round(n), currency);
const byDateDesc = (a: DailyExpenseInput, b: DailyExpenseInput) => (a.expense_date < b.expense_date ? 1 : a.expense_date > b.expense_date ? -1 : 0);
const dayCount = (n: number) => (n === 1 ? "יום אחד" : `${n} ימים`);

const PREPAID_GROUPS: { key: PrepaidGroup; label: string }[] = [
  { key: "beforeTrip", label: "לפני הטיול" },
  { key: "upcoming", label: "לימים הבאים" },
  { key: "afterTrip", label: "אחרי הטיול" },
];

const TABS: { key: Tab; label: string; hint: string }[] = [
  { key: "days", label: "ימים", hint: "הקו = יעד ליום" },
  { key: "categories", label: "קטגוריות", hint: "כולל מה ששולם מראש" },
  { key: "cities", label: "ערים", hint: "ממוצע ליום בכל עיר" },
];

/** Dates of itinerary days that contain a flight entry (read-only). */
export function useFlightDates(): ReadonlySet<string> {
  const tripId = useActiveTripId();
  const { version } = useActiveVersion(tripId);
  const { data } = useQuery({
    queryKey: ["budget-flight-days", tripId, version?.id ?? null],
    enabled: !!tripId && !!version?.id,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("day_entries")
        .select("day_id, itinerary_days!inner(trip_id, version_id, date)")
        .eq("entry_type", "flight")
        .eq("itinerary_days.trip_id", tripId)
        .eq("itinerary_days.version_id", version!.id);
      if (error) throw error;
      const rows = (data ?? []) as unknown as { itinerary_days: { date: string } | null }[];
      return rows.map((r) => r.itinerary_days?.date).filter((d): d is string => !!d);
    },
  });
  return useMemo(() => new Set(data ?? []), [data]);
}

/**
 * Budget page body: a summary card, then one list (days / categories / cities)
 * that scrolls inside itself so the page fits one screen. Rows open one sheet
 * with that slice's expenses, rendered with the page's own row. Display only.
 */
export function BudgetOverview<T extends OverviewExpense>({ expenses, startDate, endDate, country, budget, currency, renderExpense, empty }: Props<T>) {
  const { data: itineraryDays = [] } = useDays();
  const flightDates = useFlightDates();
  const today = todayLocal();
  const [tab, setTab] = useState<Tab>("days");
  const [sheet, setSheet] = useState<SheetKey | null>(null);

  const cityByDate = useMemo(() => {
    const m: Record<string, string | null> = {};
    for (const d of itineraryDays) if (d.date && !m[d.date]) m[d.date] = d.city_label ?? null;
    return m;
  }, [itineraryDays]);

  const outlook = useMemo(() => computeOutlook({ expenses, start: startDate, end: endDate, today, budget }), [expenses, startDate, endDate, today, budget]);
  const days = useMemo(
    () => buildTripDays({ expenses, start: startDate, end: endDate, today, cityByDate, flightDates, country }),
    [expenses, startDate, endDate, today, cityByDate, flightDates, country],
  );
  const pastDays = useMemo(() => days.filter((d) => !d.isFuture).reverse(), [days]);
  const prepaid = useMemo(() => prepaidExpenses(expenses, startDate, endDate, today), [expenses, startDate, endDate, today]);
  const cats = useMemo(() => categoryTotals(expenses, CATEGORY_ORDER), [expenses]);
  const cities = useMemo(() => cityBreakdown(pastDays), [pastDays]);

  // Daily target: today's allowance during the trip; after it, the planned budget ÷ days.
  const phase = outlook.pace.phase;
  const target =
    outlook.allowedPerDay != null
      ? Math.max(0, outlook.allowedPerDay)
      : budget > 0 && phase === "after" && outlook.tripDays > 0
        ? budget / outlook.tripDays
        : null;
  // Without a target there is no line to explain on the days tab.
  const hint = tab === "days" && target == null ? "" : TABS.find((t) => t.key === tab)!.hint;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-2">
      <TopCard expenses={expenses} outlook={outlook} budget={budget} currency={currency} />

      {expenses.length === 0 ? (
        <div className="flex-1 min-h-0 overflow-y-auto">{empty}</div>
      ) : (
        <>
          <div role="tablist" aria-label="פירוט ההוצאות" className="shrink-0 grid grid-cols-3 gap-1 rounded-full bg-muted p-1">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                id={`budget-tab-${t.key}`}
                aria-controls="budget-tabpanel"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`min-h-11 rounded-full text-sm ${tab === t.key ? "bg-card font-semibold shadow-sm text-foreground" : "text-muted-foreground"}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <section
            id="budget-tabpanel"
            role="tabpanel"
            aria-labelledby={`budget-tab-${tab}`}
            className="flex-1 min-h-0 flex flex-col rounded-2xl border border-border bg-card overflow-hidden"
          >
            <ul className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-border">
              {tab === "days" && (
                <DayList
                  days={pastDays}
                  phase={phase}
                  target={target}
                  remainingToday={outlook.remainingToday != null && target != null ? target - outlook.todaySpent : null}
                  currency={currency}
                  onOpen={(date) => setSheet({ kind: "day", date })}
                />
              )}
              {tab === "categories" && (
                <CategoryList cats={cats} currency={currency} onOpen={(category) => setSheet({ kind: "category", category })} />
              )}
              {tab === "cities" && (
                <CityList cities={cities} target={target} currency={currency} onOpen={(city) => setSheet({ kind: "city", city })} />
              )}
            </ul>
            <div className="shrink-0 border-t border-border flex items-center justify-between gap-2 ps-3 text-xs text-muted-foreground">
              <span className="min-w-0 truncate">{hint}</span>
              {prepaid.items.length > 0 && (
                <button type="button" onClick={() => setSheet({ kind: "prepaid" })} className="min-h-11 shrink-0 px-3 inline-flex items-center gap-0.5 font-medium text-foreground">
                  שולם מראש <bdi className="tabular-nums">{whole(prepaid.total, currency)}</bdi> <ChevronLeft size={14} aria-hidden />
                </button>
              )}
            </div>
          </section>
        </>
      )}

      <DetailSheet
        sheet={sheet}
        setSheet={setSheet}
        expenses={expenses}
        days={days}
        cities={cities}
        prepaid={prepaid}
        currency={currency}
        renderExpense={renderExpense}
      />
    </div>
  );
}

// ---------------------------------------------------------------- top card

const CHIP: Record<CopyStatus, string> = {
  good: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200",
  warn: "bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200",
  over: "bg-red-100 text-red-800 dark:bg-red-900/50 dark:text-red-200",
  neutral: "bg-muted text-muted-foreground",
};
const STATUS_TEXT: Record<CopyStatus, string> = {
  good: "text-emerald-700 dark:text-emerald-300",
  warn: "text-amber-700 dark:text-amber-300",
  over: "text-red-700 dark:text-red-300",
  neutral: "text-muted-foreground",
};
const STATUS_BAR: Record<CopyStatus, string> = {
  good: "bg-emerald-500",
  warn: "bg-amber-500",
  over: "bg-red-500",
  neutral: "bg-[color:var(--accent)]",
};

function TopCard({ expenses, outlook, budget, currency }: {
  expenses: DailyExpenseInput[];
  outlook: ReturnType<typeof computeOutlook>;
  budget: number;
  currency: string;
}) {
  const copy = budgetCopy(outlook, budget, (n) => formatMoney(n, currency));
  const pace = outlook.pace;
  const hasBudget = budget > 0;
  const total = expenses.reduce((s, e) => s + (Number(e.amount_ils) || 0), 0);
  const left = budget - total;
  const during = pace.phase === "during";
  const dayLine =
    pace.phase === "during" ? `יום ${pace.passedDays} מתוך ${outlook.tripDays}`
    : pace.phase === "before" ? `${outlook.tripDays} ימי טיול`
    : pace.phase === "after" ? "הטיול הסתיים"
    : null;

  const allowed = outlook.allowedPerDay != null ? Math.max(0, outlook.allowedPerDay) : null;
  const remaining = allowed != null ? Math.round(allowed) - Math.round(outlook.todaySpent) : null;

  return (
    <section className="shrink-0 rounded-2xl border border-border bg-card px-3.5 py-3" aria-label="מצב התקציב">
      {(hasBudget && copy.title) || dayLine ? (
        <div className="flex items-center justify-between gap-2 min-h-6">
          {hasBudget && copy.title ? (
            <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${CHIP[copy.status]}`}>{copy.title}</span>
          ) : <span />}
          {dayLine && <span className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">{dayLine}</span>}
        </div>
      ) : null}

      {hasBudget ? (
        <>
          <div className="mt-1 flex items-baseline gap-2 min-w-0 flex-wrap">
            <bdi className={`text-[40px] leading-[1.1] font-bold tabular-nums ${left < 0 ? "text-red-700 dark:text-red-300" : ""}`}>{whole(Math.abs(left), currency)}</bdi>
            <span className="text-sm text-muted-foreground">
              {left < 0 ? "מעל התקציב של" : "נשאר מתוך"} <bdi className="tabular-nums">{whole(budget, currency)}</bdi>
            </span>
          </div>
          <div
            className="mt-1.5 h-2 w-full rounded-full bg-muted overflow-hidden"
            role="progressbar"
            aria-label="נוצל מהתקציב"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(Math.min(100, (total / budget) * 100))}
          >
            <div className={`h-full rounded-full ${left < 0 ? "bg-red-500" : STATUS_BAR[copy.status]}`} style={{ width: `${Math.min(100, Math.max(0, (total / budget) * 100))}%` }} />
          </div>
          {copy.forecast && <p className={`mt-1.5 text-[13px] leading-snug font-medium ${STATUS_TEXT[copy.status]}`}>{copy.forecast}</p>}
        </>
      ) : (
        <>
          <div className="mt-1 flex items-baseline gap-2 min-w-0 flex-wrap">
            <span className="text-sm text-muted-foreground">הוצאתם</span>
            <bdi className="text-[40px] leading-[1.1] font-bold tabular-nums">{whole(total, currency)}</bdi>
          </div>
          {!during && pace.average != null && (
            <p className="mt-1 text-[13px] text-muted-foreground">בממוצע <bdi className="tabular-nums">{whole(pace.average, currency)}</bdi> ליום</p>
          )}
          {pace.phase === "unknown" && <p className="mt-1 text-[13px] text-muted-foreground">{copy.lines[0]}</p>}
        </>
      )}

      {during && (
        <div className={`mt-2.5 grid gap-1.5 ${hasBudget && remaining != null ? "grid-cols-3" : "grid-cols-2"}`}>
          <Tile label="הוצאתם היום" value={whole(outlook.todaySpent, currency)} />
          {hasBudget && remaining != null ? (
            <>
              {remaining < 0 ? (
                <Tile label="חרגתם היום" value={whole(-remaining, currency)} className="bg-red-50 text-red-800 dark:bg-red-950/60 dark:text-red-200" />
              ) : (
                <Tile label="אפשר עוד היום" value={whole(remaining, currency)} className="bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-100 dark:ring-emerald-800" />
              )}
              <Tile label="יעד ליום" value={whole(allowed ?? 0, currency)} />
            </>
          ) : (
            <Tile label="ממוצע ליום" value={pace.average != null ? whole(pace.average, currency) : "—"} />
          )}
        </div>
      )}
    </section>
  );
}

function Tile({ label, value, className = "bg-muted/60" }: { label: string; value: string; className?: string }) {
  return (
    <div className={`min-w-0 rounded-xl px-2 py-1.5 ${className}`}>
      <div className="text-[11px] leading-tight opacity-80 truncate">{label}</div>
      <bdi className="block text-base font-semibold tabular-nums truncate">{value}</bdi>
    </div>
  );
}

// ---------------------------------------------------------------- list rows

function Bar({ percent, color, className, targetPercent }: { percent: number; color?: string; className?: string; targetPercent?: number | null }) {
  return (
    <span dir="rtl" className="relative block h-2 rounded-full bg-muted" aria-hidden>
      {percent > 0 && <span className={`absolute inset-y-0 right-0 rounded-full ${className ?? ""}`} style={{ width: `${percent}%`, background: color }} />}
      {targetPercent != null && (
        <span className="absolute -top-1 -bottom-1 w-px bg-foreground/70" style={{ right: `calc(${Math.min(100, Math.max(0, targetPercent))}% - 0.5px)` }} />
      )}
    </span>
  );
}

function Row({ onClick, highlight, label, start, middle, end, aria }: {
  onClick: () => void;
  highlight?: boolean;
  label: string;
  start: ReactNode;
  middle: ReactNode;
  end: ReactNode;
  aria: string;
}) {
  return (
    <li className={highlight ? "bg-[color:var(--accent-soft)]/60" : undefined}>
      <button
        type="button"
        onClick={onClick}
        aria-label={aria}
        data-row={label}
        className="w-full min-h-14 px-3 py-1.5 grid grid-cols-[6.25rem_minmax(0,1fr)_5.75rem] items-center gap-3 text-right"
      >
        <span className="min-w-0">{start}</span>
        <span className="min-w-0">{middle}</span>
        <span className="min-w-0 text-left">{end}</span>
      </button>
    </li>
  );
}

const TONE_FILL = {
  ok: "bg-emerald-500 dark:bg-emerald-400",
  over: "bg-gradient-to-l from-orange-500 to-red-500 dark:from-orange-400 dark:to-red-400",
  none: "bg-foreground/35",
} as const;

function DiffLine({ amount, target, currency }: { amount: number; target: number | null; currency: string }) {
  const d = targetDiff(amount, target);
  if (!d) return null;
  if (d.kind === "exact") return <span className="block text-[11px] text-muted-foreground">בדיוק ביעד</span>;
  return d.kind === "under" ? (
    <span className="block text-[11px] text-emerald-700 dark:text-emerald-300 whitespace-nowrap"><bdi>{whole(d.amount, currency)}</bdi> מתחת</span>
  ) : (
    <span className="block text-[11px] text-red-700 dark:text-red-300 whitespace-nowrap"><bdi>+{whole(d.amount, currency)}</bdi> מעל</span>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <li className="px-3 py-4 text-sm text-muted-foreground">{children}</li>;
}

function DayList({ days, phase, target, remainingToday, currency, onOpen }: {
  days: TripDay[];
  phase: string;
  target: number | null;
  remainingToday: number | null;
  currency: string;
  onOpen: (date: string) => void;
}) {
  if (days.length === 0) {
    return <Empty>{phase === "unknown" ? "צריך להגדיר תאריכי טיול כדי לראות ימים." : "הטיול עוד לא התחיל."}</Empty>;
  }
  const scale = Math.max(days.reduce((m, d) => Math.max(m, d.total), 0), target ?? 0);
  const targetPct = target != null && scale > 0 ? (target / scale) * 100 : null;
  return (
    <>
      {days.map((d) => {
        const name = d.isToday ? "היום" : hebrewWeekday(d.date) ?? d.date;
        const place = d.city ?? (d.isFlight ? "טיסה" : null);
        const flightOnly = d.isFlight && !(d.total > 0);
        const tone = amountTone(d.total, target) ?? "none";
        const rem = d.isToday && remainingToday != null ? Math.round(remainingToday) : null;
        return (
          <Row
            key={d.date}
            label={d.date}
            highlight={d.isToday}
            onClick={() => onOpen(d.date)}
            aria={`${name}, ${shortDayLabel(d.date)}${place ? `, ${place}` : ""}: ${flightOnly ? "אין הוצאות" : whole(d.total, currency)}`}
            start={
              <>
                <span className={`block text-sm truncate ${d.isToday ? "font-semibold" : "font-medium"}`}>{name}</span>
                <span className="block text-[11px] text-muted-foreground truncate">
                  <span className="tabular-nums">{shortDayLabel(d.date)}</span>
                  {place && <> · <bdi>{place}</bdi></>}
                </span>
              </>
            }
            middle={flightOnly ? null : <Bar percent={barPercent(d.total, scale)} className={TONE_FILL[tone]} targetPercent={targetPct} />}
            end={
              flightOnly ? (
                <span className="text-sm text-muted-foreground">—</span>
              ) : (
                <>
                  <bdi className="block text-sm font-semibold tabular-nums">{whole(d.total, currency)}</bdi>
                  {rem != null ? (
                    rem < 0 ? (
                      <span className="block text-[11px] text-red-700 dark:text-red-300 whitespace-nowrap">חרגתם <bdi>{whole(-rem, currency)}</bdi></span>
                    ) : (
                      <span className="block text-[11px] text-emerald-700 dark:text-emerald-300 whitespace-nowrap">אפשר עוד <bdi>{whole(rem, currency)}</bdi></span>
                    )
                  ) : (
                    <DiffLine amount={d.total} target={target} currency={currency} />
                  )}
                </>
              )
            }
          />
        );
      })}
    </>
  );
}

function CategoryList({ cats, currency, onOpen }: { cats: CategoryStat[]; currency: string; onOpen: (c: string) => void }) {
  const total = cats.reduce((s, c) => s + c.total, 0);
  const max = cats.reduce((m, c) => Math.max(m, c.total), 0);
  if (cats.length === 0) return <Empty>אין הוצאות.</Empty>;
  return (
    <>
      {cats.map((c) => {
        const pct = total > 0 ? Math.round((c.total / total) * 100) : 0;
        return (
          <Row
            key={c.category}
            label={c.category}
            onClick={() => onOpen(c.category)}
            aria={`${catLabel(c.category)}: ${whole(c.total, currency)}, ${pct}% מההוצאות`}
            start={
              <>
                <span className="block text-sm font-medium truncate">{catLabel(c.category)}</span>
                <span className="block text-[11px] text-muted-foreground truncate tabular-nums">{pct}% מההוצאות</span>
              </>
            }
            middle={<Bar percent={barPercent(c.total, max)} color={catColor(c.category)} />}
            end={
              <>
                <bdi className="block text-sm font-semibold tabular-nums">{whole(c.total, currency)}</bdi>
                {c.category === OTHER_CATEGORY && <span className="block text-[11px] font-medium text-orange-600 dark:text-orange-400">לסווג ›</span>}
              </>
            }
          />
        );
      })}
    </>
  );
}

function CityList({ cities, target, currency, onOpen }: { cities: CityStat[]; target: number | null; currency: string; onOpen: (c: string) => void }) {
  if (cities.length === 0) return <Empty>אין עדיין ימים עם עיר במסלול.</Empty>;
  const scale = Math.max(cities.reduce((m, c) => Math.max(m, c.average), 0), target ?? 0);
  const targetPct = target != null && scale > 0 ? (target / scale) * 100 : null;
  return (
    <>
      {cities.map((c) => (
        <Row
          key={c.city}
          label={c.city}
          onClick={() => onOpen(c.city)}
          aria={`${c.city}: ${dayCount(c.days)}, ${whole(c.total, currency)}, ממוצע ${whole(c.average, currency)} ליום`}
          start={
            <>
              <bdi className="block text-sm font-medium truncate">{c.city}</bdi>
              <span className="block text-[11px] text-muted-foreground truncate">
                {dayCount(c.days)} · <bdi className="tabular-nums">{whole(c.total, currency)}</bdi>
              </span>
            </>
          }
          middle={<Bar percent={barPercent(c.average, scale)} className={TONE_FILL[amountTone(c.average, target) ?? "none"]} targetPercent={targetPct} />}
          end={
            <>
              <span className="block text-sm font-semibold tabular-nums whitespace-nowrap">
                <bdi>{whole(c.average, currency)}</bdi><span className="text-[11px] font-normal text-muted-foreground"> ליום</span>
              </span>
              <DiffLine amount={c.average} target={target} currency={currency} />
            </>
          }
        />
      ))}
    </>
  );
}

// ---------------------------------------------------------------- sheet

function DetailSheet<T extends OverviewExpense>({ sheet, setSheet, expenses, days, cities, prepaid, currency, renderExpense }: {
  sheet: SheetKey | null;
  setSheet: (s: SheetKey | null) => void;
  expenses: T[];
  days: TripDay<T>[];
  cities: CityStat[];
  prepaid: ReturnType<typeof prepaidExpenses<T>>;
  currency: string;
  renderExpense: (e: T) => ReactNode;
}) {
  // Derived from the live query on every render, so edits and deletes show at once.
  let title = "";
  let subtitle = "";
  let headline: ReactNode = null;
  let breakdown: Record<string, number> | null = null;
  let groups: { label: string | null; items: T[] }[] = [];

  if (sheet?.kind === "day") {
    const d = days.find((x) => x.date === sheet.date);
    title = `${d?.isToday ? "היום" : hebrewWeekday(sheet.date) ?? ""} · ${shortDayLabel(sheet.date)}`;
    subtitle = [d ? `יום ${d.dayNumber}` : "", d?.cityLabel ?? ""].filter(Boolean).join(" · ");
    headline = whole(d?.total ?? 0, currency);
    breakdown = d?.byCategory ?? null;
    groups = [{ label: null, items: [...(d?.items ?? [])].sort(byDateDesc) }];
  } else if (sheet?.kind === "category") {
    const items = expenses.filter((e) => e.category === sheet.category).sort(byDateDesc);
    title = catLabel(sheet.category);
    subtitle = items.length === 1 ? "הוצאה אחת" : `${items.length} הוצאות`;
    headline = whole(items.reduce((s, e) => s + Number(e.amount_ils), 0), currency);
    groups = [{ label: null, items }];
  } else if (sheet?.kind === "city") {
    const stat = cities.find((c) => c.city === sheet.city);
    const items = days.filter((d) => !d.isFuture && d.city === sheet.city).flatMap((d) => d.items).sort(byDateDesc);
    title = sheet.city;
    headline = stat ? (
      <span className="text-lg">
        <bdi>{whole(stat.total, currency)}</bdi> · {dayCount(stat.days)} · <bdi>{whole(stat.average, currency)}</bdi> ליום
      </span>
    ) : whole(0, currency);
    breakdown = categoryAmounts(items);
    groups = [{ label: null, items }];
  } else if (sheet?.kind === "prepaid") {
    title = "שולם מראש";
    subtitle = "לא נכלל בממוצע";
    headline = whole(prepaid.total, currency);
    groups = PREPAID_GROUPS.map((g) => ({ label: g.label, items: prepaid.groups[g.key] })).filter((g) => g.items.length > 0);
  }

  const parts = breakdown ? categoriesPresent([breakdown], CATEGORY_ORDER).filter((c) => (breakdown![c] ?? 0) > 0) : [];
  const partsTotal = parts.reduce((s, c) => s + (breakdown![c] ?? 0), 0);
  const empty = groups.every((g) => g.items.length === 0);

  return (
    <BottomSheet open={sheet != null} onOpenChange={(o) => !o && setSheet(null)} title={title} description={subtitle || undefined}>
      {/* budget-page scopes the page's light-mode colour tokens inside the portal. */}
      <div className="budget-page pb-2">
        <div className="text-2xl font-semibold tabular-nums">{typeof headline === "string" ? <bdi>{headline}</bdi> : headline}</div>
        {parts.length > 0 && partsTotal > 0 && (
          <>
            <div dir="rtl" className="mt-2 flex h-2.5 w-full rounded-full overflow-hidden bg-muted" role="img" aria-label={`פילוח: ${parts.map((c) => `${catLabel(c)} ${whole(breakdown![c], currency)}`).join(", ")}`}>
              {parts.map((c) => (
                <span key={c} style={{ width: `${((breakdown![c] ?? 0) / partsTotal) * 100}%`, background: catColor(c) }} />
              ))}
            </div>
            <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {parts.map((c) => (
                <li key={c} className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: catColor(c) }} />
                  {catLabel(c)} <bdi className="tabular-nums">{whole(breakdown![c], currency)}</bdi>
                </li>
              ))}
            </ul>
          </>
        )}
        {empty ? (
          <p className="mt-3 text-sm text-muted-foreground">אין הוצאות.</p>
        ) : (
          groups.map((g, i) => (
            <div key={g.label ?? i} className="mt-3">
              {g.label && <h3 className="text-xs font-medium text-muted-foreground mb-1">{g.label}</h3>}
              <div className="rounded-xl border border-border divide-y divide-border">
                {g.items.map((e) => <div key={e.id}>{renderExpense(e)}</div>)}
              </div>
            </div>
          ))
        )}
      </div>
    </BottomSheet>
  );
}
