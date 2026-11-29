// Loaded with React.lazy from DailySpendSection so the bar-chart code ships in its own chunk.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BarChart, Bar, Cell, XAxis, YAxis, Tooltip, ReferenceLine } from "recharts";
import { formatMoney } from "@/lib/currency";
import { shortDayLabel, type DayBucket } from "@/lib/budget-daily";

/** Each day's column (and its tap area) is at least this wide. */
const BAND_PX = 44;
const HEIGHT = 190;

type Props = {
  buckets: DayBucket[];
  categories: string[];
  colors: Record<string, string>;
  labels: Record<string, string>;
  average: number | null;
  currency: string;
  selectedDate: string | null;
  /** Index (in `buckets`) to bring into view on first render. */
  anchorIndex: number;
  onSelect: (date: string) => void;
};

type Row = { date: string; label: string; dayNumber: number; total: number } & Record<string, number | string>;

export default function DailySpendChart({ buckets, categories, colors, labels, average, currency, selectedDate, anchorIndex, onSelect }: Props) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState(0);

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    setBoxWidth(el.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setBoxWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const width = Math.max(boxWidth, buckets.length * BAND_PX);
  const band = buckets.length > 0 ? width / buckets.length : BAND_PX;

  // Bring the anchor day (today / last day) into view when the window changes.
  useEffect(() => {
    const el = boxRef.current;
    if (!el || boxWidth === 0) return;
    const target = (anchorIndex + 1) * band - el.clientWidth + band / 2;
    el.scrollLeft = Math.max(0, Math.min(target, el.scrollWidth - el.clientWidth));
  }, [anchorIndex, band, boxWidth, buckets.length]);

  const rows: Row[] = buckets.map((b) => {
    const r: Row = { date: b.date, label: shortDayLabel(b.date), dayNumber: b.dayNumber, total: b.total };
    for (const c of categories) r[c] = b.byCategory[c] ?? 0;
    return r;
  });

  const dim = (date: string) => (selectedDate && selectedDate !== date ? 0.3 : 1);

  return (
    <div
      ref={boxRef}
      dir="ltr"
      className="budget-daily-scroll w-full max-w-full overflow-x-auto overflow-y-hidden overscroll-x-contain"
      style={{ height: HEIGHT + 4 }}
    >
      {boxWidth > 0 && (
        <BarChart
          width={width}
          height={HEIGHT}
          data={rows}
          margin={{ top: 8, right: 4, bottom: 0, left: 4 }}
          barCategoryGap="18%"
          onClick={(state) => {
            const date = (state?.activePayload?.[0]?.payload as Row | undefined)?.date;
            if (date) onSelect(date);
          }}
          style={{ cursor: "pointer" }}
        >
          <XAxis
            dataKey="label"
            interval={0}
            tickLine={false}
            axisLine={{ stroke: "var(--border)" }}
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            height={22}
          />
          <YAxis hide domain={[0, "dataMax"]} />
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.5 }}
            allowEscapeViewBox={{ x: false, y: true }}
            content={({ active, payload }) => {
              const row = payload?.[0]?.payload as Row | undefined;
              if (!active || !row) return null;
              return (
                <div dir="rtl" className="rounded-lg border border-border bg-popover text-popover-foreground px-2.5 py-2 text-xs shadow-md min-w-[8rem]">
                  <div className="font-medium">יום {row.dayNumber} · {row.label}</div>
                  <div className="tabular-nums font-semibold mt-0.5"><bdi>{formatMoney(row.total, currency)}</bdi></div>
                  {categories.filter((c) => Number(row[c]) > 0).map((c) => (
                    <div key={c} className="flex items-center gap-1.5 mt-0.5">
                      <span className="inline-block w-2 h-2 rounded-full shrink-0" style={{ background: colors[c] ?? "var(--chart-6)" }} />
                      <span className="flex-1">{labels[c] ?? c}</span>
                      <span className="tabular-nums"><bdi>{formatMoney(Number(row[c]), currency)}</bdi></span>
                    </div>
                  ))}
                </div>
              );
            }}
          />
          {categories.map((c) => (
            <Bar key={c} dataKey={c} stackId="day" fill={colors[c] ?? "var(--chart-6)"} isAnimationActive={false}>
              {rows.map((r) => <Cell key={r.date} fillOpacity={dim(r.date)} />)}
            </Bar>
          ))}
          {average != null && average > 0 && (
            <ReferenceLine y={average} stroke="var(--foreground)" strokeOpacity={0.55} strokeDasharray="4 3" ifOverflow="extendDomain" />
          )}
        </BarChart>
      )}
    </div>
  );
}
