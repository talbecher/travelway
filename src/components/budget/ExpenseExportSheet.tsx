import { useMemo, useState } from "react";
import { FileText, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useDays, useHotels, useRecs } from "@/hooks/use-trip";
import { useFlightDates } from "@/components/budget/BudgetOverview";
import { CATEGORY_LABELS } from "@/lib/constants";
import { todayLocal } from "@/lib/format";
import { buildExportTable, exportFileName, toCsv, type ExportExpense } from "@/lib/expense-export";
import { saveOrShareFile } from "@/lib/file-save";

type Trip = {
  title?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  destination_country?: string | null;
} | null | undefined;

/**
 * Body of the budget page's "ייצוא" sheet. Read-only: builds the file from the
 * data already in the query cache (works offline) and never writes anything.
 * Only CSV is offered — the project has no spreadsheet library, and adding one
 * is out of scope.
 */
export function ExpenseExportSheet({
  expenses,
  trip,
  baseCurrency,
  onDone,
}: {
  /** undefined while the expenses query has no data (not loaded / offline without cache). */
  expenses: ExportExpense[] | undefined;
  trip: Trip;
  baseCurrency: string;
  onDone: () => void;
}) {
  const { data: itineraryDays = [] } = useDays();
  const flightDates = useFlightDates();
  const recsQ = useRecs();
  const hotelsQ = useHotels();
  const [busy, setBusy] = useState(false);

  const hasLinks = (expenses ?? []).some((x) => x.linked_recommendation_id || x.linked_hotel_id);
  // Names are still on their way only while a fetch is actually running (offline = paused → export with what we have).
  const namesLoading = hasLinks && ((recsQ.isPending && recsQ.fetchStatus === "fetching") || (hotelsQ.isPending && hotelsQ.fetchStatus === "fetching"));

  const recNames = useMemo(() => Object.fromEntries((recsQ.data ?? []).map((r) => [r.id, r.name ?? ""])), [recsQ.data]);
  const hotelNames = useMemo(() => Object.fromEntries((hotelsQ.data ?? []).map((h) => [h.id, h.hotel_name ?? ""])), [hotelsQ.data]);
  const cityByDate = useMemo(() => {
    const m: Record<string, string | null> = {};
    for (const d of itineraryDays) if (d.date && !m[d.date]) m[d.date] = d.city_label ?? null;
    return m;
  }, [itineraryDays]);

  const count = expenses?.length ?? 0;
  const disabled = !expenses || count === 0 || busy || namesLoading;

  const exportCsv = async () => {
    if (!expenses || expenses.length === 0) return;
    setBusy(true);
    try {
      const today = todayLocal();
      const table = buildExportTable(expenses, {
        start: trip?.start_date,
        end: trip?.end_date,
        today,
        cityByDate,
        flightDates,
        country: trip?.destination_country,
        categoryLabels: CATEGORY_LABELS,
        recNames,
        hotelNames,
        baseCurrency,
      });
      const blob = new Blob([toCsv(table.headers, table.rows)], { type: "text/csv;charset=utf-8" });
      const name = exportFileName(trip?.title, today, "csv");
      const result = await saveOrShareFile(blob, name, "הוצאות הטיול");
      if (result === "downloaded") toast.success("הקובץ ירד למכשיר");
      if (result !== "cancelled") onDone();
    } catch {
      toast.error("לא הצלחנו ליצור את הקובץ. נסו שוב.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 pb-2">
      {!expenses ? (
        <p className="text-sm text-muted-foreground" role="status">
          נתוני ההוצאות עדיין לא נטענו למכשיר. התחברו לרשת, פתחו את עמוד התקציב ונסו שוב.
        </p>
      ) : count === 0 ? (
        <p className="text-sm text-muted-foreground" role="status">אין עדיין הוצאות לייצוא.</p>
      ) : (
        <p className="text-sm text-muted-foreground">
          {count === 1 ? "הוצאה אחת" : `${count} הוצאות`}, ממוינות לפי תאריך, עם שורת סה״כ בסוף. הקובץ נוצר מהנתונים שכבר במכשיר.
        </p>
      )}

      <button
        type="button"
        onClick={exportCsv}
        disabled={disabled}
        className="w-full min-h-11 rounded-xl border border-border bg-card px-4 py-3 flex items-center gap-3 text-start disabled:opacity-50"
      >
        {busy || namesLoading ? <Loader2 size={20} className="animate-spin shrink-0" aria-hidden /> : <FileText size={20} className="shrink-0" aria-hidden />}
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-medium">CSV</span>
          <span className="block text-xs text-muted-foreground">
            {namesLoading ? "טוען שמות של המלצות ומלונות…" : "נפתח ב־Excel, Numbers ו־Google Sheets"}
          </span>
        </span>
      </button>
    </div>
  );
}
