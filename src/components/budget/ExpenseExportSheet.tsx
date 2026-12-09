import { useMemo, useState } from "react";
import { ChevronRight, Copy, Download, FileText, Loader2, Share2 } from "lucide-react";
import { toast } from "sonner";
import { useDays, useHotels, useRecs } from "@/hooks/use-trip";
import { useFlightDates } from "@/components/budget/BudgetOverview";
import { CATEGORY_LABELS } from "@/lib/constants";
import { todayLocal } from "@/lib/format";
import { BottomSheetFooter } from "@/components/BottomSheet";
import {
  buildExportTable,
  buildPreview,
  CSV_MIME,
  exportFileName,
  formatAmount,
  previewSummary,
  toCsv,
  toTsv,
  type ExportExpense,
  type ExportPreview,
  type ExportTable,
} from "@/lib/expense-export";
import { canCopyText, canShareFile, downloadFile, isEmbedded, makeFile, shareFile } from "@/lib/file-save";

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
 * "CSV" opens a compact list of the exact file rows (grouped by classification),
 * with share / save / copy-for-Sheets in the sheet footer.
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
  // Inside an iframe (e.g. the editor preview) sharing and downloads are restricted.
  const [embedded] = useState(isEmbedded);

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
  const primary = "bg-[color:var(--accent)] text-[color:var(--accent-foreground)]";
  const secondary = "border border-border bg-card text-foreground";

  return (
    <div className="flex flex-col gap-3" data-testid="export-preview">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {/* LTR and each "-" part isolated, so the Hebrew next to the dates is not reordered. */}
          <div
            className="text-sm font-medium whitespace-nowrap overflow-hidden text-ellipsis text-start"
            dir="ltr"
            data-testid="export-file-name"
            title={preview.fileName}
          >
            {preview.fileName.split("-").map((part, i) => (
              <span key={i}>{i > 0 && "-"}<bdi>{part}</bdi></span>
            ))}
          </div>
          <div className="text-xs text-muted-foreground mt-0.5" data-testid="export-summary">
            {previewSummary(preview, currency)}
          </div>
        </div>
        <button
          type="button"
          onClick={onBack}
          data-testid="export-back"
          className="h-11 min-h-11 shrink-0 rounded-full border border-border px-3 text-sm inline-flex items-center gap-1"
        >
          <ChevronRight size={16} aria-hidden />
          חזרה
        </button>
      </div>

      <div data-testid="export-list">
        {preview.groups.map((g) => (
          <section key={g.cls} aria-label={g.label} data-testid={`export-group-${g.cls}`}>
            <h3 className="sticky top-0 z-[1] bg-surface flex items-baseline justify-between gap-2 py-1.5 text-xs font-medium text-muted-foreground border-b border-border">
              <span>{g.label} · {g.items.length}</span>
              <span dir="ltr" className="tabular-nums" data-testid="export-group-total">{formatAmount(g.total, currency, 0)}</span>
            </h3>
            <ul>
              {g.items.map((it, i) => (
                <li key={i} className="min-h-14 py-2 flex flex-col justify-center gap-0.5 border-b border-border last:border-b-0" data-testid="export-row">
                  <div className="flex items-baseline gap-3">
                    <span className="flex-1 min-w-0 truncate text-sm" title={it.title}>{it.title || "\u00a0"}</span>
                    <span dir="ltr" className="shrink-0 text-sm font-semibold tabular-nums">{formatAmount(it.amount, currency)}</span>
                  </div>
                  {(it.meta || it.foreign) && (
                    <div className="flex items-baseline gap-3 text-xs text-muted-foreground">
                      <span className="flex-1 min-w-0 truncate" data-testid="export-row-meta">{it.meta}</span>
                      {it.foreign && <span dir="ltr" className="shrink-0 tabular-nums" data-testid="export-row-foreign">{it.foreign}</span>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <BottomSheetFooter>
        {(!canShare || embedded) && (
          <p className="text-xs text-muted-foreground mb-2" role="note" data-testid="export-share-note">
            שיתוף לא זמין כאן. נסו מהאפליקציה המותקנת, או השתמשו ב'העתק לגיליון'.
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          {canShare && (
            <button type="button" onClick={share} disabled={busy} data-testid="export-share" className={`${btn} col-span-2 ${primary}`}>
              {busy ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Share2 size={16} aria-hidden />}
              שתף
            </button>
          )}
          <button type="button" onClick={save} data-testid="export-save" className={`${btn} ${canShare ? secondary : primary} ${canCopy ? "" : "col-span-2"}`}>
            <Download size={16} aria-hidden />
            שמור למכשיר
          </button>
          {canCopy && (
            <button type="button" onClick={copy} data-testid="export-copy" className={`${btn} ${secondary}`}>
              <Copy size={16} aria-hidden />
              העתק לגיליון
            </button>
          )}
        </div>
      </BottomSheetFooter>
    </div>
  );
}
