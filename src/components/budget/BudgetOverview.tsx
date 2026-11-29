import { useMemo, useState, type ReactNode } from "react";
import { BedDouble, ChevronLeft, ChevronRight } from "lucide-react";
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
  barPercent,
  buildTripDays,
  categoriesPresent,
  categoryAmounts,
  categoryTotals,
  cityBreakdown,
  compactAmount,
  computeOutlook,
  dayTone,
  prepaidExpenses,
  shortDayLabel,
  type CategoryStat,
  type CityStat,
  type DailyExpenseInput,
  LODGING_CATEGORY,
  type DayTone,
  type PrepaidGroup,
  type TripDay,
} from "@/lib/budget-daily";
import { budgetCopy, daySentence, topCategoriesSentence, TONE_NAME, type BudgetCopy, type CopyStatus } from "@/lib/budget-copy";

export type OverviewExpense = DailyExpenseInput & { id: string; amount_ils: number };

type BreakdownTab = "categories" | "cities";
type SheetKey =
  | { kind: "day"; date: string }
  | { kind: "category"; category: string; back?: SheetKey }
  | { kind: "city"; city: string; back?: SheetKey }
  | { kind: "prepaid" }
  | { kind: "breakdown"; tab: BreakdownTab };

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
  /** Shown in place of the day and category cards when there are no expenses. */
  empty: ReactNode;
};

const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS);
const catColor = (c: string) => CATEGORY_COLORS[c] ?? "var(--chart-6)";
const catLabel = (c: string) => CATEGORY_LABELS[c] ?? c;
/** Card and calendar amounts are whole shekels; single expense rows keep agorot. */
const whole = (n: number, currency: string) => formatMoney(Math.round(n), currency);
const byDateDesc = (a: DailyExpenseInput, b: DailyExpenseInput) => (a.expense_date < b.expense_date ? 1 : a.expense_date > b.expense_date ? -1 : 0);

const PREPAID_GROUPS: { key: PrepaidGroup; label: string }[] = [
  { key: "beforeTrip", label: "לפני הטיול" },
  { key: "upcoming", label: "לימים הבאים" },
  { key: "afterTrip", label: "אחרי הטיול" },
];

const TONE_CELL: Record<DayTone, string> = {
  good: "bg-emerald-100 text-emerald-900 dark:bg-emerald-900/60 dark:text-emerald-50",
  warn: "bg-amber-100 text-amber-900 dark:bg-amber-800/60 dark:text-amber-50",
  over: "bg-red-100 text-red-900 dark:bg-red-900/60 dark:text-red-50",
  future: "bg-muted/60 text-muted-foreground",
  neutral: "bg-card text-foreground border border-border",
};
const LEGEND: DayTone[] = ["good", "warn", "over", "future"];

/** Dates of itinerary days that contain a flight entry (read-only). */
function useFlightDates(): ReadonlySet<string> {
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
 * Budget "status vs target": today's ring and the projection, a calendar of
 * trip days, and where the money went. Rows open one sheet with that slice's
 * expenses, rendered with the page's own row. Display only — never writes.
 */
export function BudgetOverview<T extends OverviewExpense>({ expenses, startDate, endDate, country, budget, currency, renderExpense, empty }: Props<T>) {
  const { data: itineraryDays = [] } = useDays();
  const flightDates = useFlightDates();
  const today = todayLocal();
  const [selected, setSelected] = useState<string | null>(null);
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
  const prepaid = useMemo(() => prepaidExpenses(expenses, startDate, endDate, today), [expenses, startDate, endDate, today]);
  const cats = useMemo(() => categoryTotals(expenses, CATEGORY_ORDER), [expenses]);
  const cities = useMemo(() => cityBreakdown(days.filter((d) => !d.isFuture)), [days]);

  // Past days are judged against today's allowance; before the trip there is none.
  const target = outlook.allowedPerDay;
  const selectedDate = selected ?? days.find((d) => d.isToday)?.date ?? days.find((d) => !d.isFuture)?.date ?? days[0]?.date ?? null;
  const selectedDay = days.find((d) => d.date === selectedDate) ?? null;

  return (
    <div className="flex flex-col gap-2">
      <TopCard copy={budgetCopy(outlook, budget, (n) => formatMoney(n, currency))} />

      {expenses.length === 0 ? (
        empty
      ) : (
        <>
          {days.length > 0 && (
            <section className="rounded-2xl border border-border bg-card p-3" aria-label="ימי הטיול">
              <div className="flex items-baseline justify-between gap-2 mb-1.5">
                <h2 className="text-sm font-semibold">איך עברו הימים</h2>
{target != null && (
                <ul className="flex items-center gap-2 text-[10px] text-muted-foreground whitespace-nowrap" aria-label="מקרא">
                  {LEGEND.map((t) => (
                    <li key={t} className="inline-flex items-center gap-1">
                      <span aria-hidden className={`inline-block w-2.5 h-2.5 rounded-sm ${TONE_CELL[t]}`} />
                      {TONE_NAME[t]}
                    </li>
                  ))}
                </ul>
                )}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {days.map((d) => (
                  <DayCell
                    key={d.date}
                    day={d}
                    tone={dayTone(d.total, target, d.isFuture)}
                    selected={d.date === selectedDate}
                    onClick={() => setSelected(d.date)}
                  />
                ))}
              </div>
              {selectedDay && (
                <SelectedDayLine day={selectedDay} target={target} currency={currency} onOpen={() => setSheet({ kind: "day", date: selectedDay.date })} />
              )}
            </section>
          )}

          <section className="rounded-2xl border border-border bg-card p-3" aria-label="על מה הלך הכסף">
            <h2 className="text-sm font-semibold">על מה הלך הכסף</h2>
            {(() => {
              const sentence = topCategoriesSentence(cats, catLabel);
              return sentence && <p className="mb-1.5 text-[13px] text-muted-foreground">{sentence}</p>;
            })()}
            <CategoryBar cats={cats} currency={currency} />
            <ul className="mt-1.5 grid grid-cols-2 gap-x-5 gap-y-0.5 text-xs">
              {cats.map((c) => (
                <li key={c.category} className="flex items-center gap-1 min-w-0">
                  <span aria-hidden className="inline-block w-2 h-2 rounded-full shrink-0" style={{ background: catColor(c.category) }} />
                  <span className="truncate">{catLabel(c.category)}</span>
                  <bdi className="tabular-nums font-medium ms-auto whitespace-nowrap">{whole(c.total, currency)}</bdi>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between gap-2 text-xs">
              <button type="button" onClick={() => setSheet({ kind: "breakdown", tab: "categories" })} className="min-h-11 inline-flex items-center gap-0.5 font-medium">
                קטגוריות · ערים <ChevronLeft size={14} aria-hidden />
              </button>
              {prepaid.items.length > 0 && (
                <button type="button" onClick={() => setSheet({ kind: "prepaid" })} className="min-h-11 inline-flex items-center gap-0.5 text-muted-foreground">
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
        cats={cats}
        cities={cities}
        prepaid={prepaid}
        target={target}
        currency={currency}
        renderExpense={renderExpense}
      />
    </div>
  );
}

// ---------------------------------------------------------------- top card

const STATUS_TEXT: Record<CopyStatus, string> = {
  good: "text-emerald-300",
  warn: "text-amber-300",
  over: "text-red-300",
  neutral: "text-slate-50",
};
const STATUS_STROKE: Record<CopyStatus, string> = {
  good: "#6ee7b7", // emerald-300
  warn: "#fcd34d", // amber-300
  over: "#fca5a5", // red-300
  neutral: "#cbd5e1", // slate-300
};

/** Dark summary card in plain sentences; one status colour for ring and title. */
function TopCard({ copy }: { copy: BudgetCopy }) {
  const [first, ...rest] = copy.lines;
  return (
    <section
      className="rounded-2xl bg-slate-900 text-slate-50 ring-1 ring-slate-900 dark:bg-slate-950 dark:ring-slate-700 px-3.5 py-3"
      aria-label="מצב התקציב"
    >
      <div className="flex items-center gap-3">
        {copy.ring && <TodayRing ring={copy.ring} status={copy.status} />}
        <div className="min-w-0 flex-1">
          {copy.title && <h2 className={`text-2xl font-bold leading-tight ${STATUS_TEXT[copy.status]}`}>{copy.title}</h2>}
          {first && <p className={`text-[13px] leading-snug text-slate-100 ${copy.title ? "mt-0.5" : ""}`}>{first}</p>}
        </div>
      </div>
      {rest.length > 0 && (
        <div className="mt-2 space-y-0.5 text-[13px] leading-snug text-slate-100">
          {rest.map((l) => <p key={l}>{l}</p>)}
        </div>
      )}
    </section>
  );
}

function TodayRing({ ring, status }: { ring: NonNullable<BudgetCopy["ring"]>; status: CopyStatus }) {
  const size = 80;
  const stroke = 8;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={ring.ariaLabel}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.15)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={STATUS_STROKE[status]}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${c * ring.progress} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-2.5">
        <span className={`text-[11px] leading-tight ${ring.over ? "text-red-300" : "text-slate-300"}`}>{ring.caption}</span>
        <span className={`text-base font-semibold tabular-nums ${ring.over ? "text-red-300" : ""}`}><bdi>{ring.amount}</bdi></span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- calendar

const hasLodging = (day: TripDay) => day.items.some((e) => e.category === LODGING_CATEGORY);

function DayCell({ day, tone, selected, onClick }: { day: TripDay; tone: DayTone; selected: boolean; onClick: () => void }) {
  const dom = Number(day.date.slice(8, 10));
  const showFlight = day.isFlight && day.total <= 0;
  const lodged = day.isFuture && hasLodging(day);
  const status = TONE_NAME[tone];
  const aria = [
    `יום ${day.dayNumber}`,
    shortDayLabel(day.date),
    !day.isFuture && day.total > 0 ? String(Math.round(day.total)) : "",
    status,
    day.isToday ? "היום" : "",
    showFlight ? "טיסה" : "",
    lodged ? "לינה שולמה" : "",
  ].filter(Boolean).join(", ");
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={aria}
      aria-pressed={selected}
      className={`min-h-11 min-w-0 rounded-lg flex flex-col items-center justify-center leading-none gap-0.5 ${TONE_CELL[tone]} ${
        day.isToday ? "outline outline-2 outline-dashed outline-offset-1 outline-foreground" : ""
      } ${selected ? "ring-2 ring-[color:var(--accent)] ring-offset-1 ring-offset-card" : ""}`}
    >
      <span className={`tabular-nums ${day.isFuture ? "text-xs font-medium" : "text-[10px] opacity-80"}`}>{dom}</span>
      {day.isFuture ? (
        lodged && (
          <span role="img" aria-label="לינה שולמה" className="inline-flex">
            <BedDouble size={13} aria-hidden />
          </span>
        )
      ) : (
        <span className="text-[11px] font-semibold tabular-nums">
          {showFlight ? <span aria-hidden>✈</span> : day.total > 0 ? compactAmount(day.total) : <span aria-hidden className="opacity-50">·</span>}
        </span>
      )}
    </button>
  );
}

function SelectedDayLine({ day, target, currency, onOpen }: { day: TripDay; target: number | null; currency: string; onOpen: () => void }) {
  const sentence = daySentence({ total: day.total, target, isFuture: day.isFuture, hasLodging: hasLodging(day) }, (n) => formatMoney(n, currency));
  return (
    <div className="mt-1.5 flex items-center gap-2 rounded-xl bg-muted/50 ps-3 text-sm">
      <div className="min-w-0 flex-1 py-1">
        <div className="font-medium truncate">
          יום {day.dayNumber} · {shortDayLabel(day.date)}
          {day.city && <> · <bdi className="text-muted-foreground font-normal">{day.city}</bdi></>}
        </div>
        <div className="text-xs text-muted-foreground">{sentence}</div>
      </div>
      <button type="button" onClick={onOpen} className="min-h-11 shrink-0 px-3 inline-flex items-center gap-0.5 text-xs font-medium">
        פירוט <ChevronLeft size={14} aria-hidden />
      </button>
    </div>
  );
}

function CategoryBar({ cats, currency }: { cats: CategoryStat[]; currency: string }) {
  const total = cats.reduce((s, c) => s + c.total, 0);
  const label = cats.map((c) => `${catLabel(c.category)} ${whole(c.total, currency)}`).join(", ");
  return (
    <div dir="rtl" className="flex h-2.5 w-full rounded-full overflow-hidden bg-muted" role="img" aria-label={`פילוח לפי קטגוריות: ${label}`}>
      {total > 0 && cats.map((c) => <span key={c.category} style={{ width: `${(c.total / total) * 100}%`, background: catColor(c.category) }} />)}
    </div>
  );
}

// ---------------------------------------------------------------- sheet

function ListRow({ label, percent, barStyle, barClass, amount, onClick }: {
  label: ReactNode;
  percent: number;
  barStyle?: React.CSSProperties;
  barClass?: string;
  amount: ReactNode;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="w-full h-[52px] px-3 grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-3 text-right">
      <span className="text-sm truncate">{label}</span>
      <span dir="rtl" className="h-2 rounded-full bg-muted overflow-hidden" aria-hidden>
        {percent > 0 && <span className={`block h-full rounded-full ${barClass ?? ""}`} style={{ width: `${percent}%`, ...barStyle }} />}
      </span>
      <span className="text-sm font-semibold tabular-nums">{amount}</span>
    </button>
  );
}

function DetailSheet<T extends OverviewExpense>({ sheet, setSheet, expenses, days, cats, cities, prepaid, target, currency, renderExpense }: {
  sheet: SheetKey | null;
  setSheet: (s: SheetKey | null) => void;
  expenses: T[];
  days: TripDay<T>[];
  cats: CategoryStat[];
  cities: CityStat[];
  prepaid: ReturnType<typeof prepaidExpenses<T>>;
  target: number | null;
  currency: string;
  renderExpense: (e: T) => ReactNode;
}) {
  // Derived from the live query on every render, so edits and deletes show at once.
  let title = "";
  let subtitle = "";
  let headline: ReactNode = null;
  let breakdown: Record<string, number> | null = null;
  let groups: { label: string | null; items: T[] }[] = [];
  let body: ReactNode = null;
  const back = sheet && "back" in sheet ? sheet.back : undefined;

  if (sheet?.kind === "day") {
    const d = days.find((x) => x.date === sheet.date);
    title = d ? `יום ${d.dayNumber} · ${shortDayLabel(sheet.date)}` : shortDayLabel(sheet.date);
    subtitle = d?.cityLabel ?? "";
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
        <bdi>{whole(stat.total, currency)}</bdi> · {stat.days === 1 ? "יום אחד" : `${stat.days} ימים`} · <bdi>{whole(stat.average, currency)}</bdi> ליום
      </span>
    ) : whole(0, currency);
    breakdown = categoryAmounts(items);
    groups = [{ label: null, items }];
  } else if (sheet?.kind === "prepaid") {
    title = "שולם מראש";
    subtitle = "לא נכלל בממוצע";
    headline = whole(prepaid.total, currency);
    groups = PREPAID_GROUPS.map((g) => ({ label: g.label, items: prepaid.groups[g.key] })).filter((g) => g.items.length > 0);
  } else if (sheet?.kind === "breakdown") {
    title = "קטגוריות וערים";
    const tab = sheet.tab;
    body = (
      <>
        <div role="tablist" aria-label="פירוט" className="grid grid-cols-2 gap-1 rounded-full bg-muted p-1">
          {(["categories", "cities"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setSheet({ kind: "breakdown", tab: k })}
              className={`min-h-11 rounded-full text-sm ${tab === k ? "bg-card font-semibold shadow-sm" : "text-muted-foreground"}`}
            >
              {k === "categories" ? "קטגוריות" : "ערים"}
            </button>
          ))}
        </div>
        <div role="tabpanel" className="mt-2 rounded-xl border border-border divide-y divide-border">
          {tab === "categories" ? (() => {
            const max = cats.reduce((m, c) => Math.max(m, c.total), 0);
            return cats.map((c) => (
              <ListRow
                key={c.category}
                label={catLabel(c.category)}
                percent={barPercent(c.total, max)}
                barStyle={{ background: catColor(c.category) }}
                amount={<bdi>{whole(c.total, currency)}</bdi>}
                onClick={() => setSheet({ kind: "category", category: c.category, back: sheet })}
              />
            ));
          })() : cities.length === 0 ? (
            <p className="px-3 py-4 text-sm text-muted-foreground">אין עדיין ימים עם עיר במסלול.</p>
          ) : (() => {
            const max = cities.reduce((m, c) => Math.max(m, c.average), 0);
            const t = target != null ? Math.max(0, target) : null;
            return cities.map((c) => (
              <ListRow
                key={c.city}
                label={<bdi>{c.city}</bdi>}
                percent={barPercent(c.average, max)}
                barClass={t != null && c.average > t ? "bg-amber-500 dark:bg-amber-400" : "bg-emerald-800/35 dark:bg-emerald-300/35"}
                amount={<><bdi>{whole(c.average, currency)}</bdi> <span className="text-xs font-normal text-muted-foreground">ליום</span></>}
                onClick={() => setSheet({ kind: "city", city: c.city, back: sheet })}
              />
            ));
          })()}
        </div>
      </>
    );
  }

  const parts = breakdown ? categoriesPresent([breakdown], CATEGORY_ORDER).filter((c) => (breakdown![c] ?? 0) > 0) : [];
  const partsTotal = parts.reduce((s, c) => s + (breakdown![c] ?? 0), 0);
  const empty = groups.every((g) => g.items.length === 0);

  return (
    <BottomSheet open={sheet != null} onOpenChange={(o) => !o && setSheet(null)} title={title} description={subtitle || undefined}>
      {/* budget-page scopes the page's light-mode colour tokens inside the portal. */}
      <div className="budget-page pb-2">
        {back && (
          <button type="button" onClick={() => setSheet(back)} className="min-h-11 -mt-1 mb-1 inline-flex items-center gap-1 text-sm text-muted-foreground">
            <ChevronRight size={16} aria-hidden /> חזרה
          </button>
        )}
        {body ?? (
          <>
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
          </>
        )}
      </div>
    </BottomSheet>
  );
}
