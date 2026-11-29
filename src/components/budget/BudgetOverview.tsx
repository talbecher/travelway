import { useMemo, useState, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";
import { BottomSheet } from "@/components/BottomSheet";
import { useDays } from "@/hooks/use-trip";
import { formatMoney } from "@/lib/currency";
import { todayLocal } from "@/lib/format";
import { CATEGORY_LABELS, CATEGORY_COLORS } from "@/lib/constants";
import {
  amountTone,
  barPercent,
  buildDayRows,
  categoriesPresent,
  categoryAmounts,
  categoryTotals,
  cityBreakdown,
  computePace,
  maxDayTotal,
  prepaidExpenses,
  shortDayLabel,
  type DailyExpenseInput,
  type DayRow,
  type Pace,
  type PrepaidGroup,
} from "@/lib/budget-daily";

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
  budget: number;
  currency: string;
  /** The page's existing expense row (with its edit and delete actions). */
  renderExpense: (e: T) => ReactNode;
  /** Shown in place of the list when there are no expenses. */
  empty: ReactNode;
};

const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS);
const catColor = (c: string) => CATEGORY_COLORS[c] ?? "var(--chart-6)";
const catLabel = (c: string) => CATEGORY_LABELS[c] ?? c;
const PREPAID_GROUPS: { key: PrepaidGroup; label: string }[] = [
  { key: "beforeTrip", label: "לפני הטיול" },
  { key: "upcoming", label: "לימים הבאים" },
  { key: "afterTrip", label: "אחרי הטיול" },
];
const TABS: { key: Tab; label: string }[] = [
  { key: "days", label: "ימים" },
  { key: "categories", label: "קטגוריות" },
  { key: "cities", label: "ערים" },
];

const BAR_OVER = "bg-amber-500 dark:bg-amber-400";
const BAR_OK = "bg-emerald-800/35 dark:bg-emerald-300/35";
const TEXT_OVER = "text-amber-700 dark:text-amber-300";
const TEXT_OK = "text-emerald-700 dark:text-emerald-300";

const byDateDesc = (a: DailyExpenseInput, b: DailyExpenseInput) => (a.expense_date < b.expense_date ? 1 : a.expense_date > b.expense_date ? -1 : 0);

/**
 * Budget overview: summary card, Days/Categories/Cities tabs and one scrolling
 * list. Tapping a row opens a sheet with that row's expenses, rendered with the
 * page's own row so edit and delete stay where they were. Display only.
 */
export function BudgetOverview<T extends OverviewExpense>({ expenses, startDate, endDate, budget, currency, renderExpense, empty }: Props<T>) {
  const { data: days = [] } = useDays();
  const today = todayLocal();
  const [tab, setTab] = useState<Tab>("days");
  const [sheet, setSheet] = useState<SheetKey | null>(null);

  const cityByDate = useMemo(() => {
    const m: Record<string, string | null> = {};
    for (const d of days) if (d.date && !m[d.date]) m[d.date] = d.city_label ?? null;
    return m;
  }, [days]);

  const pace = useMemo(() => computePace({ expenses, start: startDate, end: endDate, today, budget }), [expenses, startDate, endDate, today, budget]);
  const prepaid = useMemo(() => prepaidExpenses(expenses, startDate, endDate, today), [expenses, startDate, endDate, today]);
  const rows = useMemo(() => buildDayRows({ expenses, start: startDate, end: endDate, today, cityByDate }), [expenses, startDate, endDate, today, cityByDate]);
  const cats = useMemo(() => categoryTotals(expenses, CATEGORY_ORDER), [expenses]);
  const cities = useMemo(() => cityBreakdown(rows), [rows]);

  // Amounts above zero only compare against a non-negative allowance.
  const allowed = pace.allowed != null ? Math.max(0, pace.allowed) : null;
  const todayRow = rows.find((r) => r.isToday) ?? null;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-3">
      <SummaryCard pace={pace} budget={budget} currency={currency} allowed={allowed} todayTotal={todayRow ? todayRow.total : null} />

      {expenses.length === 0 ? (
        <div className="flex-1 min-h-0 overflow-y-auto">{empty}</div>
      ) : (
        <>
          <div role="tablist" aria-label="תצוגת הוצאות" className="grid grid-cols-3 gap-1 rounded-full bg-muted p-1 shrink-0">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`min-h-11 rounded-full text-sm ${tab === t.key ? "bg-card text-foreground font-semibold shadow-sm" : "text-muted-foreground"}`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-0 flex flex-col rounded-2xl border border-border bg-card overflow-hidden">
            <div role="tabpanel" className="flex-1 min-h-0 overflow-y-auto overscroll-contain divide-y divide-border">
              {tab === "days" && (
                rows.length === 0 ? (
                  <EmptyLine>{pace.phase === "before" ? "הימים יופיעו כשהטיול יתחיל." : "כדי לראות ימים צריך להגדיר תאריכי טיול."}</EmptyLine>
                ) : (
                  (() => {
                    const max = maxDayTotal(rows);
                    return rows.map((r) => (
                      <ListRow
                        key={r.date}
                        highlight={r.isToday}
                        label={<>{shortDayLabel(r.date)}{r.city && <> <bdi>{r.city}</bdi></>}</>}
                        ariaLabel={`יום ${r.dayNumber}, ${shortDayLabel(r.date)}${r.city ? `, ${r.city}` : ""}`}
                        percent={barPercent(r.total, max)}
                        barClass={amountTone(r.total, allowed) === "over" ? BAR_OVER : BAR_OK}
                        amount={r.total > 0 ? formatMoney(r.total, currency) : "—"}
                        muted={r.total <= 0}
                        onClick={() => setSheet({ kind: "day", date: r.date })}
                      />
                    ));
                  })()
                )
              )}
              {tab === "categories" && (() => {
                const max = cats.reduce((m, c) => Math.max(m, c.total), 0);
                return cats.map((c) => (
                  <ListRow
                    key={c.category}
                    label={catLabel(c.category)}
                    percent={barPercent(c.total, max)}
                    barStyle={{ background: catColor(c.category) }}
                    amount={formatMoney(c.total, currency)}
                    onClick={() => setSheet({ kind: "category", category: c.category })}
                  />
                ));
              })()}
              {tab === "cities" && (
                cities.length === 0 ? (
                  <EmptyLine>אין עדיין ימים עם עיר במסלול.</EmptyLine>
                ) : (() => {
                  const max = cities.reduce((m, c) => Math.max(m, c.average), 0);
                  return cities.map((c) => (
                    <ListRow
                      key={c.city}
                      label={<bdi>{c.city}</bdi>}
                      ariaLabel={`${c.city}, ממוצע ליום`}
                      percent={barPercent(c.average, max)}
                      barClass={amountTone(c.average, allowed) === "over" ? BAR_OVER : BAR_OK}
                      amount={formatMoney(c.average, currency)}
                      onClick={() => setSheet({ kind: "city", city: c.city })}
                    />
                  ));
                })()
              )}
            </div>

            {(allowed != null || prepaid.items.length > 0) && (
              <div className="shrink-0 border-t border-border flex items-center justify-between gap-2 px-3 text-xs text-muted-foreground">
                <span className="min-w-0 truncate py-2">
                  {allowed != null && tab !== "categories" && (
                    <>
                      <span aria-hidden className={`inline-block w-2.5 h-2.5 rounded-sm align-middle me-1 ${BAR_OVER}`} />
                      כתום = מעל <bdi>{formatMoney(allowed, currency)}</bdi> ליום
                    </>
                  )}
                </span>
                {prepaid.items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSheet({ kind: "prepaid" })}
                    className="min-h-11 shrink-0 inline-flex items-center gap-0.5 font-medium text-foreground"
                  >
                    שולם מראש <bdi className="tabular-nums">{formatMoney(prepaid.total, currency)}</bdi>
                    <ChevronLeft size={14} aria-hidden />
                  </button>
                )}
              </div>
            )}
          </div>
        </>
      )}

      <DetailSheet
        sheet={sheet}
        onClose={() => setSheet(null)}
        expenses={expenses}
        rows={rows}
        cities={cities}
        prepaid={prepaid}
        currency={currency}
        renderExpense={renderExpense}
      />
    </div>
  );
}

const STATUS: Record<string, { label: string; cls: string }> = {
  good: { label: "בקצב", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200" },
  warn: { label: "מעט מעל הקצב", cls: "bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200" },
  over: { label: "מעל הקצב", cls: "bg-red-100 text-red-800 dark:bg-red-900/60 dark:text-red-200" },
};

function SummaryCard({ pace, budget, currency, allowed, todayTotal }: {
  pace: Pace;
  budget: number;
  currency: string;
  allowed: number | null;
  todayTotal: number | null;
}) {
  const status = pace.status ? STATUS[pace.status] : null;
  const avg = pace.average != null ? formatMoney(pace.average, currency) : "—";
  if (budget <= 0) {
    return (
      <div className="shrink-0 rounded-2xl border border-border bg-card px-4 py-3 grid grid-cols-2 gap-3">
        <Stat label="הוצאנו" value={formatMoney(pace.totalSpent, currency)} />
        <Stat label="ממוצע ליום" value={avg} />
      </div>
    );
  }
  const remaining = budget - pace.totalSpent;
  const pct = Math.min(100, Math.max(0, (pace.totalSpent / budget) * 100));
  const todayTone = todayTotal != null ? amountTone(todayTotal, allowed) : null;
  return (
    <div className="shrink-0 rounded-2xl border border-border bg-card px-4 py-3 space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 text-sm">
          <span className={`text-2xl font-semibold tabular-nums ${remaining < 0 ? "text-red-700 dark:text-red-300" : ""}`}>
            <bdi>{formatMoney(remaining, currency)}</bdi>
          </span>{" "}
          <span className="text-muted-foreground">נשאר מ-<bdi>{formatMoney(budget, currency)}</bdi></span>
        </p>
        {status && <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium ${status.cls}`}>{status.label}</span>}
      </div>
      <div
        dir="rtl"
        role="progressbar"
        aria-label="הוצאות מתוך התקציב"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
        className="h-2 w-full rounded-full bg-muted overflow-hidden"
      >
        <div className={`h-full rounded-full ${remaining < 0 ? "bg-red-500" : "bg-[color:var(--accent)]"}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <Stat
          label="היום"
          value={todayTotal != null ? formatMoney(todayTotal, currency) : "—"}
          valueClass={todayTone === "over" ? TEXT_OVER : todayTone === "ok" ? TEXT_OK : ""}
        />
        <Stat label="מותר ליום" value={allowed != null ? formatMoney(allowed, currency) : "—"} />
        <Stat label="ממוצע" value={avg} />
      </div>
    </div>
  );
}

function Stat({ label, value, valueClass = "" }: { label: string; value: string; valueClass?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-muted-foreground">{label}</div>
      <div className={`text-sm font-semibold tabular-nums truncate ${valueClass}`}><bdi>{value}</bdi></div>
    </div>
  );
}

function ListRow({ label, ariaLabel, percent, barClass, barStyle, amount, muted = false, highlight = false, onClick }: {
  label: ReactNode;
  ariaLabel?: string;
  percent: number;
  barClass?: string;
  barStyle?: React.CSSProperties;
  amount: string;
  muted?: boolean;
  highlight?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel ? `${ariaLabel}: ${amount}` : undefined}
      aria-current={highlight ? "date" : undefined}
      className={`w-full h-[52px] px-3 grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-3 text-right ${highlight ? "bg-[color:var(--accent)]/10 font-semibold" : ""}`}
    >
      <span className="text-sm truncate">{label}</span>
      {/* dir=rtl: the bar grows from the right, next to the label. */}
      <span dir="rtl" className="h-2 rounded-full bg-muted overflow-hidden" aria-hidden>
        {percent > 0 && <span className={`block h-full rounded-full ${barClass ?? ""}`} style={{ width: `${percent}%`, ...barStyle }} />}
      </span>
      <span className={`text-sm tabular-nums ${muted ? "text-muted-foreground" : "font-semibold"}`}><bdi>{amount}</bdi></span>
    </button>
  );
}

function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="px-3 py-4 text-sm text-muted-foreground">{children}</p>;
}

function DetailSheet<T extends OverviewExpense>({ sheet, onClose, expenses, rows, cities, prepaid, currency, renderExpense }: {
  sheet: SheetKey | null;
  onClose: () => void;
  expenses: T[];
  rows: DayRow<T>[];
  cities: ReturnType<typeof cityBreakdown>;
  prepaid: ReturnType<typeof prepaidExpenses<T>>;
  currency: string;
  renderExpense: (e: T) => ReactNode;
}) {
  // Derived from the live query on every render, so edits and deletes show at once.
  let title = "";
  let subtitle = "";
  let total = 0;
  let breakdown: Record<string, number> | null = null;
  let groups: { label: string | null; items: T[] }[] = [];

  if (sheet?.kind === "day") {
    const r = rows.find((x) => x.date === sheet.date);
    title = r ? `יום ${r.dayNumber} · ${shortDayLabel(sheet.date)}` : shortDayLabel(sheet.date);
    subtitle = r?.cityLabel ?? "";
    total = r?.total ?? 0;
    breakdown = r?.byCategory ?? null;
    groups = [{ label: null, items: r?.items ?? [] }];
  } else if (sheet?.kind === "category") {
    const items = expenses.filter((e) => e.category === sheet.category).sort(byDateDesc);
    title = catLabel(sheet.category);
    subtitle = items.length === 1 ? "הוצאה אחת" : `${items.length} הוצאות`;
    total = items.reduce((s, e) => s + Number(e.amount_ils), 0);
    groups = [{ label: null, items }];
  } else if (sheet?.kind === "city") {
    const stat = cities.find((c) => c.city === sheet.city);
    const items = rows.filter((r) => r.city === sheet.city).flatMap((r) => r.items).sort(byDateDesc);
    title = sheet.city;
    subtitle = stat ? `${stat.days === 1 ? "יום אחד" : `${stat.days} ימים`} · ממוצע ${formatMoney(stat.average, currency)} ליום` : "";
    total = stat?.total ?? 0;
    breakdown = categoryAmounts(items);
    groups = [{ label: null, items }];
  } else if (sheet?.kind === "prepaid") {
    title = "שולם מראש";
    subtitle = "לא נכלל בממוצע";
    total = prepaid.total;
    groups = PREPAID_GROUPS.map((g) => ({ label: g.label, items: prepaid.groups[g.key] })).filter((g) => g.items.length > 0);
  }

  const parts = breakdown ? categoriesPresent([breakdown], CATEGORY_ORDER).filter((c) => (breakdown![c] ?? 0) > 0) : [];
  const empty = groups.every((g) => g.items.length === 0);

  return (
    <BottomSheet open={sheet != null} onOpenChange={(o) => !o && onClose()} title={title} description={subtitle || undefined}>
      {/* budget-page scopes the page's light-mode row styles inside the portal. */}
      <div className="budget-page pb-2">
        <div className="text-2xl font-semibold tabular-nums"><bdi>{formatMoney(total, currency)}</bdi></div>
        {parts.length > 0 && total > 0 && (
          <>
            <div dir="rtl" className="mt-2 flex h-2.5 w-full rounded-full overflow-hidden bg-muted" aria-hidden>
              {parts.map((c) => (
                <span key={c} style={{ width: `${((breakdown![c] ?? 0) / total) * 100}%`, background: catColor(c) }} />
              ))}
            </div>
            <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {parts.map((c) => (
                <li key={c} className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: catColor(c) }} />
                  {catLabel(c)} <bdi className="tabular-nums">{formatMoney(breakdown![c], currency)}</bdi>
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
