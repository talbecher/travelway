import { useMemo, useState } from "react";
import { ChevronRight, Copy, Download, FileText, Loader2, Share2 } from "lucide-react";
import { toast } from "sonner";
import { useDays, useHotels, useRecs } from "@/hooks/use-trip";
import { useFlightDates } from "@/components/budget/BudgetOverview";
import { CATEGORY_LABELS } from "@/lib/constants";
import { formatMoney } from "@/lib/currency";
import { todayLocal } from "@/lib/format";
import {
  AMOUNT_COL,
  buildExportTable,
  buildPreview,
  CSV_MIME,
  exportFileName,
  previewCell,
  toCsv,
  toTsv,
  type ExportExpense,
  type ExportPreview,
  type ExportTable,
} from "@/lib/expense-export";
import { canCopyText, canShareFile, downloadFile, makeFile, shareFile } from "@/lib/file-save";

type Trip = {
  title?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  destination_country?: string | null;
} | null | undefined;

/** The built file plus its screen model; both come from the same ExportTable. */
export type Built = { table: ExportTable; preview: ExportPreview; blob: Blob; file: File | null; canShare: boolean; canCopy: boolean };

/**
 * Body of the budget page's "ייצוא" sheet. Read-only: builds the file from the
 * data already in the query cache (works offline) and never writes anything.
 * "CSV" opens a preview of the exact file rows, with share / save / copy.
 * Only CSV is offered — the project has no spreadsheet library.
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
  const [built, setBuilt] = useState<Built | null>(null);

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
  const disabled = !expenses || count === 0 || namesLoading;

  const openPreview = () => {
    if (!expenses || expenses.length === 0) return;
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
      const name = exportFileName(trip?.title, today, "csv");
      const blob = new Blob([toCsv(table.headers, table.rows)], { type: CSV_MIME });
      const file = makeFile(blob, name);
      setBuilt({ table, preview: buildPreview(table, name), blob, file, canShare: canShareFile(file), canCopy: canCopyText() });
    } catch {
      toast.error("לא הצלחנו ליצור את הקובץ. נסו שוב.");
    }
  };

  if (built) return <ExportPreviewView built={built} currency={baseCurrency} onBack={() => setBuilt(null)} onDone={onDone} />;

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
        onClick={openPreview}
        disabled={disabled}
        data-testid="export-csv"
        className="w-full min-h-11 rounded-xl border border-border bg-card px-4 py-3 flex items-center gap-3 text-start disabled:opacity-50"
      >
        {namesLoading ? <Loader2 size={20} className="animate-spin shrink-0" aria-hidden /> : <FileText size={20} className="shrink-0" aria-hidden />}
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-medium">CSV</span>
          <span className="block text-xs text-muted-foreground">
            {namesLoading ? "טוען שמות של המלצות ומלונות…" : "תצוגה מקדימה, ואז שיתוף, שמירה או העתקה"}
          </span>
        </span>
      </button>
    </div>
  );
}

export function ExportPreviewView({ built, currency, onBack, onDone }: { built: Built; currency: string; onBack: () => void; onDone: () => void }) {
  const { preview, table, blob, file, canShare, canCopy } = built;
  const [busy, setBusy] = useState(false);
  const money = (n: number) => formatMoney(n, currency);

  const share = async () => {
    if (!file) return;
    setBusy(true);
    try {
      if ((await shareFile(file, "הוצאות הטיול")) === "shared") onDone();
    } catch {
      toast.error("השיתוף לא הצליח. אפשר לשמור את הקובץ למכשיר.");
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    try {
      downloadFile(blob, preview.fileName);
      toast.success(`נשמר בתיקיית ההורדות · ${preview.fileName}`);
    } catch {
      toast.error("לא הצלחנו לשמור את הקובץ. נסו שוב.");
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(toTsv(table.headers, table.rows));
      toast.success("הטבלה הועתקה. אפשר להדביק ב־Google Sheets או ב־Excel.");
    } catch {
      toast.error("ההעתקה לא הצליחה.");
    }
  };

  const btn = "h-11 min-h-11 rounded-full px-4 text-sm font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50";

  return (
    <div className="flex flex-col gap-2 max-h-[min(72dvh,640px)] min-h-0" data-testid="export-preview">
      <div className="flex items-start gap-2 shrink-0">
        <button type="button" onClick={onBack} aria-label="חזרה לאפשרויות הייצוא" className="w-11 h-11 min-h-0 shrink-0 rounded-full border border-border flex items-center justify-center">
          <ChevronRight size={18} aria-hidden />
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium break-all" dir="ltr" data-testid="export-file-name" title={preview.fileName}>
            {/* Each "-" part isolated, so Hebrew next to the dates is not reordered. */}
            {preview.fileName.split("-").map((part, i) => (
              <span key={i}>{i > 0 && "-"}<bdi>{part}</bdi></span>
            ))}
          </div>
          <div className="text-xs text-muted-foreground" data-testid="export-summary">
            {preview.count === 1 ? "תנועה אחת" : `${preview.count} תנועות`} · סה״כ {money(preview.total)}
            {preview.prepaidTotal !== 0 ? ` · שולם מראש ${money(preview.prepaidTotal)}` : ""}
          </div>
        </div>
      </div>

      <div className="flex-auto min-h-0 overflow-auto rounded-xl border border-border overscroll-contain" data-testid="export-table">
        <table className="text-xs border-separate border-spacing-0 min-w-max">
          <thead>
            <tr>
              {preview.headers.map((h, i) => (
                <th
                  key={h}
                  scope="col"
                  className={`sticky top-0 z-10 bg-muted px-2 py-2 text-start font-medium whitespace-nowrap border-b border-border ${i === 0 ? "start-0 z-20 border-e" : ""}`}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {preview.rows.map((r, ri) => (
              <tr key={ri}>
                {r.map((c, ci) => (
                  <td
                    key={ci}
                    className={`px-2 py-1.5 align-top border-b border-border ${ci === 0 ? "sticky start-0 z-[1] bg-surface border-e" : ""} ${ci === 4 ? "whitespace-pre-line min-w-[10rem] max-w-[16rem]" : "whitespace-nowrap"} ${typeof c === "number" ? "tabular-nums" : ""}`}
                  >
                    {/* dir on an inner span: on the cell it would flip the sticky column's inline start to the left. */}
                    {typeof c === "number" || ci === 0 ? <span dir="ltr">{previewCell(c)}</span> : previewCell(c)}
                  </td>
                ))}
              </tr>
            ))}
            {preview.hiddenCount > 0 && (
              <tr>
                <td colSpan={preview.headers.length} className="px-2 py-2 text-muted-foreground border-b border-border" data-testid="export-hidden">
                  ועוד {preview.hiddenCount} שורות בקובץ
                </td>
              </tr>
            )}
            <tr className="font-semibold">
              {preview.summary.map((c, ci) => (
                <td
                  key={ci}
                  className={`px-2 py-2 whitespace-nowrap bg-muted ${ci === 0 ? "sticky start-0 z-[1] border-e" : ""} ${ci === AMOUNT_COL ? "tabular-nums" : ""}`}
                >
                  {typeof c === "number" ? <span dir="ltr">{previewCell(c)}</span> : previewCell(c)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap gap-2 shrink-0 pt-1">
        {canShare && (
          <button type="button" onClick={share} disabled={busy} data-testid="export-share" className={`${btn} flex-1 bg-[color:var(--accent)] text-white`}>
            {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Share2 size={16} aria-hidden />}
            שתף
          </button>
        )}
        <button type="button" onClick={save} data-testid="export-save" className={`${btn} flex-1 ${canShare ? "border border-border" : "bg-[color:var(--accent)] text-white"}`}>
          <Download size={16} aria-hidden />
          שמור למכשיר
        </button>
        {canCopy && (
          <button type="button" onClick={copy} data-testid="export-copy" className={`${btn} border border-border`}>
            <Copy size={16} aria-hidden />
            העתק
          </button>
        )}
      </div>
    </div>
  );
}
