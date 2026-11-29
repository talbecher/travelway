import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { ClientOnly } from "@/components/ClientOnly";
import { useDays } from "@/hooks/use-trip";
import { formatMoney } from "@/lib/currency";
import { todayLocal } from "@/lib/format";
import { CATEGORY_LABELS, CATEGORY_COLORS } from "@/lib/constants";
import {
  buildDayRows,
  categoriesPresent,
  cityBreakdown,
  computePace,
  filterRowsByCity,
  maxDayTotal,
  prepaidExpenses,
  shortDayLabel,
  tripCities,
  type DayRange,
  type DayRow,
  type Pace,
} from "@/lib/budget-daily";

export type DailyExpense = {
  id: string;
  expense_date: string;
  category: string;
  amount_ils: number | string;
  description: string | null;
  amount_foreign: number | null;
  foreign_currency: string | null;
};

type Props = {
  expenses: DailyExpense[];
  startDate: string | null | undefined;
  endDate: string | null | undefined;
  budget: number;
  currency: string;
};

const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS);
const PREPAID_GROUPS = [
  { key: "beforeTrip", label: "לפני הטיול" },
  { key: "upcoming", label: "לימים הבאים" },
  { key: "afterTrip", label: "אחרי הטיול" },
] as const;
const catColor = (c: string) => CATEGORY_COLORS[c] ?? "var(--chart-6)";
const catLabel = (c: string) => CATEGORY_LABELS[c] ?? c;

/** Per-day spending: pace, prepaid, filters, per-city and per-day lists. Display only — never writes. */
export function DailySpendSection(props: Props) {
  return (
    <section className="budget-daily bg-card border border-border rounded-2xl p-4 space-y-4 min-w-0" aria-label="הוצאות לפי ימים">
      <h2 className="text-base font-medium">הוצאות לפי ימים</h2>
      <ClientOnly fallback={<div className="h-40 rounded-xl bg-muted/50 animate-pulse" />}>
        <DailySpendBody {...props} />
      </ClientOnly>
    </section>
  );
}

function DailySpendBody({ expenses, startDate, endDate, budget, currency }: Props) {
  const { data: days = [] } = useDays();
  const today = todayLocal();
  const [range, setRange] = useState<DayRange>("all");
  const [city, setCity] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [openDay, setOpenDay] = useState<string | null>(null);
  const [prepaidOpen, setPrepaidOpen] = useState(false);

  const cityByDate = useMemo(() => {
    const m: Record<string, string | null> = {};
    for (const d of days) if (d.date && !m[d.date]) m[d.date] = d.city_label ?? null;
    return m;
  }, [days]);

  const pace = useMemo(
    () => computePace({ expenses, start: startDate, end: endDate, today, budget }),
    [expenses, startDate, endDate, today, budget],
  );
  const prepaid = useMemo(() => prepaidExpenses(expenses, startDate, endDate, today), [expenses, startDate, endDate, today]);
  const cities = useMemo(() => tripCities(cityByDate), [cityByDate]);
  const categories = useMemo(
    () => categoriesPresent([Object.fromEntries(expenses.map((e) => [e.category, 1]))], CATEGORY_ORDER),
    [expenses],
  );
  const rows = useMemo(
    () => buildDayRows({ expenses, start: startDate, end: endDate, today, cityByDate, range, category }),
    [expenses, startDate, endDate, today, cityByDate, range, category],
  );
  const byCity = useMemo(() => cityBreakdown(rows), [rows]);
  const visible = useMemo(() => filterRowsByCity(rows, city), [rows, city]);
  const scale = maxDayTotal(visible);
  const legend = useMemo(() => categoriesPresent(visible.map((r) => r.byCategory), CATEGORY_ORDER), [visible]);

  if (expenses.length === 0) {
    return <p className="text-sm text-muted-foreground">עוד אין הוצאות. אחרי ההוצאה הראשונה יופיע כאן פילוח לפי ימים.</p>;
  }

  return (
    <>
      <PaceCard pace={pace} budget={budget} currency={currency} />

      {prepaid.items.length > 0 && (
        <div className="rounded-xl border border-border">
          <button
            type="button"
            onClick={() => setPrepaidOpen((v) => !v)}
            aria-expanded={prepaidOpen}
            className="w-full min-h-11 px-3 py-2.5 flex items-center gap-2 text-right"
          >
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-medium">שולם מראש</span>
              <span className="block text-xs text-muted-foreground">{prepaid.items.length === 1 ? "פריט אחד" : `${prepaid.items.length} פריטים`} לפני הטיול או לימים הבאים · לא נכלל בממוצע</span>
            </span>
            <span className="text-sm font-semibold tabular-nums"><bdi>{formatMoney(prepaid.total, currency)}</bdi></span>
            <ChevronDown size={16} className={`shrink-0 transition-transform ${prepaidOpen ? "rotate-180" : ""}`} />
          </button>
          {prepaidOpen && PREPAID_GROUPS.map(({ key, label }) =>
            prepaid.groups[key].length > 0 ? (
              <div key={key}>
                <div className="border-t border-border px-3 pt-2 pb-1 text-xs font-medium text-muted-foreground">{label}</div>
                <ExpenseList items={prepaid.groups[key]} currency={currency} showDate />
              </div>
            ) : null,
          )}
        </div>
      )}

      {pace.phase === "before" || pace.phase === "unknown" ? (
        <p className="text-sm text-muted-foreground">
          {pace.phase === "before" ? "פילוח לפי ימים יופיע כשהטיול יתחיל." : "כדי לראות פילוח לפי ימים צריך להגדיר תאריכי טיול."}
        </p>
      ) : (
        <>
          <div className="space-y-2">
            <ChipRow label="טווח">
              <Chip active={range === "all"} onClick={() => setRange("all")}>כל הטיול</Chip>
              <Chip active={range === "week"} onClick={() => setRange("week")}>השבוע</Chip>
            </ChipRow>
            {cities.length > 1 && (
              <ChipRow label="עיר">
                <Chip active={city == null} onClick={() => setCity(null)}>הכול</Chip>
                {cities.map((c) => (
                  <Chip key={c} active={city === c} onClick={() => setCity(city === c ? null : c)}><bdi>{c}</bdi></Chip>
                ))}
              </ChipRow>
            )}
            {categories.length > 1 && (
              <ChipRow label="קטגוריה">
                <Chip active={category == null} onClick={() => setCategory(null)}>הכול</Chip>
                {categories.map((c) => (
                  <Chip key={c} active={category === c} onClick={() => setCategory(category === c ? null : c)}>
                    <span aria-hidden className="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{ background: catColor(c) }} />
                    {catLabel(c)}
                  </Chip>
                ))}
              </ChipRow>
            )}
          </div>

          {byCity.length > 0 && (
            <div>
              <h3 className="text-sm font-medium mb-1">לפי עיר</h3>
              <div className="divide-y divide-border rounded-xl border border-border">
                {byCity.map((c) => {
                  const active = city === c.city;
                  return (
                    <button
                      key={c.city}
                      type="button"
                      onClick={() => setCity(active ? null : c.city)}
                      aria-pressed={active}
                      className={`w-full min-h-11 px-3 py-2 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 items-center text-right ${active ? "bg-[color:var(--accent)]/10" : ""}`}
                    >
                      <span className="min-w-0">
                        <span className={`block text-sm truncate ${active ? "font-semibold" : "font-medium"}`}><bdi>{c.city}</bdi></span>
                        <span className="block text-xs text-muted-foreground">
                          {c.days === 1 ? "יום אחד" : `${c.days} ימים`} · <bdi>{formatMoney(c.average, currency)}</bdi> ליום
                        </span>
                      </span>
                      <span className="text-sm font-semibold tabular-nums"><bdi>{formatMoney(c.total, currency)}</bdi></span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div>
            <h3 className="text-sm font-medium mb-1">לפי יום</h3>
            {legend.length > 0 && (
              <ul className="flex flex-wrap gap-x-3 gap-y-1 mb-2 text-xs text-muted-foreground" aria-label="מקרא קטגוריות">
                {legend.map((c) => (
                  <li key={c} className="inline-flex items-center gap-1.5">
                    <span aria-hidden className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: catColor(c) }} />
                    {catLabel(c)}
                  </li>
                ))}
              </ul>
            )}
            {visible.length === 0 ? (
              <p className="text-sm text-muted-foreground">אין ימים שמתאימים לסינון.</p>
            ) : (
              <div className="divide-y divide-border rounded-xl border border-border">
                {visible.map((r) => (
                  <DayRowView
                    key={r.date}
                    row={r}
                    scale={scale}
                    categories={legend}
                    currency={currency}
                    open={openDay === r.date}
                    onToggle={() => setOpenDay(openDay === r.date ? null : r.date)}
                  />
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}

const STATUS_STYLE: Record<string, { box: string; text: string; label: string }> = {
  good: { box: "border-emerald-600/40 bg-emerald-50 dark:bg-emerald-950/40", text: "text-emerald-800 dark:text-emerald-300", label: "בקצב" },
  warn: { box: "border-amber-600/40 bg-amber-50 dark:bg-amber-950/40", text: "text-amber-800 dark:text-amber-300", label: "מעט מעל הקצב" },
  over: { box: "border-red-600/40 bg-red-50 dark:bg-red-950/40", text: "text-red-800 dark:text-red-300", label: "מעל הקצב" },
};

function PaceCard({ pace, budget, currency }: { pace: Pace; budget: number; currency: string }) {
  const s = pace.status ? STATUS_STYLE[pace.status] : null;
  const avg = pace.average != null ? formatMoney(pace.average, currency) : null;
  return (
    <div className={`rounded-xl border px-3 py-2.5 ${s ? s.box : "border-border bg-muted/40"}`}>
      {pace.phase === "after" ? (
        <p className="text-sm">
          ממוצע <strong className="tabular-nums"><bdi>{avg}</bdi></strong> ליום · סה"כ{" "}
          <strong className="tabular-nums"><bdi>{formatMoney(pace.totalSpent, currency)}</bdi></strong>
        </p>
      ) : (
        <p className="text-sm leading-relaxed">
          {avg != null ? (
            <>ממוצע <strong className="tabular-nums"><bdi>{avg}</bdi></strong> ליום</>
          ) : (
            <>הטיול עוד לא התחיל</>
          )}
          {budget > 0 && pace.allowed != null && (
            <>
              {" · "}אפשר{" "}
              <strong className={`tabular-nums ${s ? s.text : ""}`}><bdi>{formatMoney(Math.max(0, pace.allowed), currency)}</bdi></strong>{" "}
              ליום עד סוף הטיול
            </>
          )}
        </p>
      )}
      {s && (
        <p className={`mt-1 text-xs font-medium ${s.text}`}>
          {s.label}
          {pace.allowed != null && pace.allowed <= 0 ? " · התקציב נוצל" : ""}
        </p>
      )}
      {pace.average != null && (
        <p className="mt-1 text-[11px] text-muted-foreground">
          {pace.phase === "after" ? `על ${pace.passedDays} ימי הטיול` : `על ${pace.passedDays} ימים שעברו כולל היום · נשארו ${pace.daysLeft}`}
        </p>
      )}
    </div>
  );
}

function ChipRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      <span className="text-xs text-muted-foreground w-14 shrink-0">{label}</span>
      {children}
    </div>
  );
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`min-h-11 rounded-full border px-3.5 text-sm inline-flex items-center gap-1.5 ${
        active ? "border-[color:var(--accent)] bg-[color:var(--accent)] text-white font-medium" : "border-border bg-background"
      }`}
    >
      {children}
    </button>
  );
}

function DayRowView({ row, scale, categories, currency, open, onToggle }: {
  row: DayRow<DailyExpense>;
  scale: number;
  categories: string[];
  currency: string;
  open: boolean;
  onToggle: () => void;
}) {
  const empty = row.total <= 0;
  const width = !empty && scale > 0 ? Math.max(2, (row.total / scale) * 100) : 0;
  return (
    <div className={row.isToday ? "bg-[color:var(--accent)]/10" : ""}>
      <button
        type="button"
        onClick={onToggle}
        disabled={row.items.length === 0}
        aria-expanded={row.items.length > 0 ? open : undefined}
        className="w-full min-h-11 px-3 py-2.5 text-right disabled:cursor-default"
      >
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 items-baseline">
          <span className={`min-w-0 text-sm ${row.isToday ? "font-semibold" : ""}`}>
            יום {row.dayNumber} · {shortDayLabel(row.date)}
            {row.cityLabel && <> · <bdi className="text-muted-foreground">{row.cityLabel}</bdi></>}
            {row.isToday && <span className="ms-1.5 rounded-full bg-[color:var(--accent)] px-1.5 py-0.5 text-[10px] font-medium text-white align-middle">היום</span>}
          </span>
          <span className={`text-sm tabular-nums ${empty ? "text-muted-foreground" : "font-semibold"}`}>
            {empty ? "—" : <bdi>{formatMoney(row.total, currency)}</bdi>}
          </span>
        </div>
        {!empty && (
          // dir=rtl so the stacked bar grows from the right edge.
          <div dir="rtl" className="mt-1.5 h-2 w-full rounded-full bg-muted overflow-hidden" aria-hidden>
            <div className="flex h-full" style={{ width: `${width}%` }}>
              {categories.map((c) => {
                const v = row.byCategory[c] ?? 0;
                return v > 0 ? <div key={c} style={{ width: `${(v / row.total) * 100}%`, background: catColor(c) }} /> : null;
              })}
            </div>
          </div>
        )}
      </button>
      {open && row.items.length > 0 && <ExpenseList items={row.items} currency={currency} />}
    </div>
  );
}

function ExpenseList({ items, currency, showDate = false }: { items: DailyExpense[]; currency: string; showDate?: boolean }) {
  return (
    <ul className="border-t border-border divide-y divide-border">
      {items.map((e) => {
        const foreign = e.amount_foreign != null && !!e.foreign_currency;
        return (
          <li key={e.id} className="px-3 py-2 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 items-center">
            <div className="min-w-0">
              <div className="text-sm break-words"><bdi>{e.description || catLabel(e.category)}</bdi></div>
              <div className="text-xs text-muted-foreground inline-flex items-center gap-1.5">
                <span aria-hidden className="inline-block w-2 h-2 rounded-full" style={{ background: catColor(e.category) }} />
                {catLabel(e.category)}
                {showDate && <> · {shortDayLabel(e.expense_date)}</>}
              </div>
            </div>
            <div className="text-left tabular-nums">
              <div className="text-sm font-semibold"><bdi>{formatMoney(Number(e.amount_ils), currency)}</bdi></div>
              {foreign && <div className="text-xs text-muted-foreground"><bdi>{formatMoney(e.amount_foreign, e.foreign_currency)}</bdi></div>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
