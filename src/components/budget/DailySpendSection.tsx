import { lazy, Suspense, useMemo, useState } from "react";
import { ClientOnly } from "@/components/ClientOnly";
import { formatMoney } from "@/lib/currency";
import { todayLocal } from "@/lib/format";
import { CATEGORY_LABELS, CATEGORY_COLORS } from "@/lib/constants";
import {
  buildDailyBuckets,
  categoriesInBuckets,
  dailyMetrics,
  dailyRange,
  defaultWindow,
  outsideRange,
  shortDayLabel,
  type DailyExpenseInput,
} from "@/lib/budget-daily";

const DailySpendChart = lazy(() => import("@/components/budget/DailySpendChart"));

const WINDOW_DAYS = 14;

type Props = {
  expenses: DailyExpenseInput[];
  startDate: string | null | undefined;
  endDate: string | null | undefined;
  budget: number;
  totalSpent: number;
  currency: string;
  selectedDate: string | null;
  onSelect: (date: string | null) => void;
};

const skeleton = <div className="h-[194px] rounded-xl bg-muted/50 animate-pulse" />;

/** Per-day spending: metrics row + stacked bar chart. Display only — never writes. */
export function DailySpendSection(props: Props) {
  return (
    <section className="budget-daily bg-card border border-border rounded-2xl p-4 space-y-3 min-w-0" aria-label="הוצאות לפי ימים">
      <h2 className="text-base font-medium">הוצאות לפי ימים</h2>
      <ClientOnly fallback={skeleton}>
        <DailySpendBody {...props} />
      </ClientOnly>
    </section>
  );
}

function DailySpendBody({ expenses, startDate, endDate, budget, totalSpent, currency, selectedDate, onSelect }: Props) {
  const [showAll, setShowAll] = useState(false);
  const today = todayLocal();

  const data = useMemo(() => {
    const range = dailyRange(startDate, endDate, expenses);
    if (!range) return null;
    const buckets = buildDailyBuckets(expenses, range.from, range.to);
    return {
      buckets,
      metrics: dailyMetrics(buckets, today),
      outside: outsideRange(expenses, range.from, range.to),
      categories: categoriesInBuckets(buckets, Object.keys(CATEGORY_LABELS)),
    };
  }, [expenses, startDate, endDate, today]);

  if (expenses.length === 0 || !data) {
    return <p className="text-sm text-muted-foreground">עוד אין הוצאות. אחרי ההוצאה הראשונה יופיע כאן פילוח לפי ימים.</p>;
  }

  const { buckets, metrics, outside, categories } = data;
  const long = buckets.length > WINDOW_DAYS;
  const win = showAll || !long ? { start: 0, end: buckets.length } : defaultWindow(buckets, today, WINDOW_DAYS);
  const visible = buckets.slice(win.start, win.end);
  const anchorGlobal = defaultWindow(buckets, today, 1).start;
  const anchorIndex = Math.max(0, Math.min(visible.length - 1, anchorGlobal - win.start));

  return (
    <>
      <div className="grid grid-cols-3 gap-2 text-center">
        <Metric
          label="היום היקר ביותר"
          value={metrics.maxDay ? formatMoney(metrics.maxDay.total, currency) : "—"}
          sub={metrics.maxDay ? `יום ${metrics.maxDay.dayNumber} · ${shortDayLabel(metrics.maxDay.date)}` : "אין עדיין"}
        />
        <Metric
          label="ממוצע ליום"
          value={metrics.average != null ? formatMoney(metrics.average, currency) : "—"}
          sub={metrics.average != null ? `על ${metrics.passedDays} ימים שעברו` : "הטיול עוד לא התחיל"}
        />
        <Metric
          label='סה"כ'
          value={formatMoney(totalSpent, currency)}
          sub={budget > 0 ? `מתוך ${formatMoney(budget, currency)}` : undefined}
        />
      </div>

      {metrics.rangeTotal > 0 ? (
        <Suspense fallback={skeleton}>
          <DailySpendChart
            buckets={visible}
            categories={categories}
            colors={CATEGORY_COLORS}
            labels={CATEGORY_LABELS}
            average={metrics.average}
            currency={currency}
            selectedDate={selectedDate}
            anchorIndex={anchorIndex}
            onSelect={(d) => onSelect(d === selectedDate ? null : d)}
          />
        </Suspense>
      ) : (
        <p className="text-sm text-muted-foreground">אין הוצאות בתאריכי הטיול.</p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          {metrics.average != null && metrics.average > 0 && (
            <>
              <span aria-hidden className="inline-block w-4 border-t border-dashed border-current" />
              ממוצע יומי
            </>
          )}
          {metrics.rangeTotal > 0 && <span>· הקישו על יום לסינון הרשימה</span>}
        </span>
        {long && metrics.rangeTotal > 0 && (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            className="min-h-11 px-2 -me-2 text-xs font-medium text-[color:var(--accent-text,var(--accent))]"
          >
            {showAll ? `${WINDOW_DAYS} ימים אחרונים` : `הצג הכול (${buckets.length} ימים)`}
          </button>
        )}
      </div>

      {outside.count > 0 && (
        <p className="text-[11px] text-muted-foreground">
          {outside.count === 1 ? "הוצאה אחת" : `${outside.count} הוצאות`} מחוץ לתאריכי הטיול (<bdi>{formatMoney(outside.total, currency)}</bdi>) כלולות בסה"כ ולא מוצגות בגרף.
        </p>
      )}
    </>
  );
}

function Metric({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0 rounded-xl bg-muted/40 px-1.5 py-2">
      <div className="text-[11px] text-muted-foreground leading-tight">{label}</div>
      <div className="text-sm font-semibold tabular-nums mt-0.5 break-words"><bdi>{value}</bdi></div>
      {sub && <div className="text-[10px] text-muted-foreground leading-tight mt-0.5">{sub}</div>}
    </div>
  );
}
