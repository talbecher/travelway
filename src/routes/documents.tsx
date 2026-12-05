import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Plus, Trash2, QrCode, Paperclip, ExternalLink, Loader2, Upload, X, Search } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import Barcode from "react-barcode";
import { toast } from "sonner";
import { assertOnline } from "@/hooks/use-online";
import { useActiveTripId } from "@/hooks/use-active-trip";
import {
  useDocuments,
  useAddDocument,
  useUpdateDocument,
  useDeleteDocument,
  DOC_TYPE_META,
  type TripDocument,
  type DocumentType,
  type BarcodeType,
  type DocumentInput,
} from "@/hooks/use-documents";
import { BottomSheet, SheetDirty } from "@/components/BottomSheet";
import { deleteConfirmOpts, useConfirm, useEmptiedGuard } from "@/components/DataGuard";
import { diffPatch, emptiedFields, isDirty } from "@/lib/edit-guard";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/DateField";
import { CategoryIcon } from "@/components/CategoryIcon";
import { supabase } from "@/integrations/supabase/client";
import { getDocumentFileUrl } from "@/lib/document-files.functions";
import { hebDate, ils } from "@/lib/format";
import { docMatchesQuery, fileBasename } from "@/lib/doc-search";
import { filterDocumentsByDate, type DocDateFilter } from "@/lib/documents-by-date";
import { useTripTodayKey } from "@/hooks/use-trip-today-key";
import { z } from "zod";

const searchSchema = z.object({
  /** Preselected date filter ("today" / "tomorrow"), e.g. from the home "today's tickets" card. */
  when: z.enum(["today", "tomorrow"]).optional().catch(undefined),
  /** A document to bring into view (and open its barcode, if it has one). */
  doc: z.string().uuid().optional().catch(undefined),
});

export const Route = createFileRoute("/documents")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "מסמכים · TravelWay" },
      { name: "description", content: "כרטיסים, אישורי הזמנה, ברקודים ומסמכי טיסה במקום אחד" },
      { property: "og:title", content: "מסמכים · TravelWay" },
      { property: "og:description", content: "כרטיסים, אישורי הזמנה, ברקודים ומסמכי טיסה במקום אחד" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DocumentsPage,
});

const FILTER_TYPES: Array<DocumentType | "all"> = [
  "all",
  "flight",
  "hotel",
  "attraction",
  "insurance",
  "visa",
  "transport",
  "other",
];

const DATE_FILTERS: Array<{ key: DocDateFilter; label: string }> = [
  { key: "today", label: "היום" },
  { key: "tomorrow", label: "מחר" },
  { key: "all", label: "הכול" },
];

/** Searchable synonyms per type, so a singular or English word still finds the plural Hebrew label. */
const TYPE_TERMS: Record<DocumentType, string> = {
  flight: "טיסה טיסות flight",
  hotel: "מלון מלונות hotel",
  attraction: "אטרקציה אטרקציות attraction",
  insurance: "ביטוח insurance",
  visa: "ויזה visa",
  transport: "תחבורה transport",
  other: "אחר other",
};

function DocumentsPage() {
  const tripId = useActiveTripId();
  const search = Route.useSearch();
  const { data: docs = [], isLoading } = useDocuments(tripId);
  const [filter, setFilter] = useState<DocumentType | "all">("all");
  const [dateFilter, setDateFilter] = useState<DocDateFilter>(search.when ?? "all");
  const todayKey = useTripTodayKey();
  const [focusDocId, setFocusDocId] = useState<string | null>(null);
  useEffect(() => {
    if (search.when) setDateFilter(search.when);
  }, [search.when]);
  const [query, setQuery] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<TripDocument | null>(null);
  const [barcodeDoc, setBarcodeDoc] = useState<TripDocument | null>(null);
  const deleteDoc = useDeleteDocument(tripId);
  const { confirm: askConfirm, dialog: confirmDialog } = useConfirm();

  const searching = query.trim().length > 0;
  const filtered = useMemo(() => {
    const byDate = filterDocumentsByDate(docs, dateFilter, todayKey);
    const byType = filter === "all" ? byDate : byDate.filter((d: TripDocument) => d.type === filter);
    if (!query.trim()) return byType;
    return byType.filter((d: TripDocument) =>
      docMatchesQuery(d, query, `${DOC_TYPE_META[d.type]?.label ?? ""} ${TYPE_TERMS[d.type] ?? ""}`),
    );
  }, [docs, filter, query, dateFilter, todayKey]);

  // Deep link (?doc=…): once loaded, bring the card into view and open its barcode, once per link.
  const handledDocRef = useRef<string | null>(null);
  useEffect(() => {
    const id = search.doc;
    if (!id || handledDocRef.current === id || isLoading) return;
    const target = docs.find((d: TripDocument) => d.id === id);
    if (!target) return;
    handledDocRef.current = id;
    setFocusDocId(id);
    if (target.barcode_value) setBarcodeDoc(target);
    const t = setTimeout(() => {
      document.getElementById(`doc-${id}`)?.scrollIntoView({ block: "center", behavior: "smooth" });
    }, 150);
    const clear = setTimeout(() => setFocusDocId(null), 2500);
    return () => { clearTimeout(t); clearTimeout(clear); };
  }, [search.doc, docs, isLoading]);

  return (
    <div className="documents-wallet pt-4 pb-8 flex flex-col gap-4">
      <style>{`
        html:not(.dark) .documents-wallet { gap: 12px; }
        html:not(.dark) .documents-wallet .wallet-card { --wallet-tint: var(--muted); --wallet-ink: var(--muted-foreground); border-inline-start: 3px solid var(--wallet-ink); border-radius: var(--radius-card); }
        html:not(.dark) .documents-wallet .wallet-card[data-type="flight"],
        html:not(.dark) .documents-wallet .wallet-card[data-type="visa"] { --wallet-tint: var(--cat-lodging-bg); --wallet-ink: var(--cat-lodging-fg); }
        html:not(.dark) .documents-wallet .wallet-card[data-type="hotel"] { --wallet-tint: var(--cat-food-bg); --wallet-ink: var(--cat-food-fg); }
        html:not(.dark) .documents-wallet .wallet-card[data-type="attraction"] { --wallet-tint: var(--cat-attraction-bg); --wallet-ink: var(--cat-attraction-fg); }
        html:not(.dark) .documents-wallet .wallet-card[data-type="insurance"],
        html:not(.dark) .documents-wallet .wallet-card[data-type="transport"] { --wallet-tint: var(--cat-booked-bg); --wallet-ink: var(--cat-booked-fg); }
        html:not(.dark) .documents-wallet .wallet-card-top { background: color-mix(in oklab, var(--wallet-tint) 45%, var(--surface)); padding-top: 12px; padding-bottom: 10px; }
        html:not(.dark) .documents-wallet .wallet-title-row { align-items: start; min-width: 0; }
        html:not(.dark) .documents-wallet .wallet-title-row > span[aria-hidden] { background: var(--wallet-tint) !important; color: var(--wallet-ink) !important; }
        html:not(.dark) .documents-wallet .wallet-title { min-width: 0; flex: 1; white-space: normal; overflow-wrap: anywhere; font-size: 15px; font-weight: 650; line-height: 1.55; }
        html:not(.dark) .documents-wallet .wallet-notes { white-space: normal; overflow-wrap: anywhere; max-width: 100%; line-height: 1.6; }
        html:not(.dark) .documents-wallet .wallet-meta { row-gap: 6px; }
        html:not(.dark) .documents-wallet .wallet-date { font-size: 13px; font-weight: 550; color: var(--foreground); font-variant-numeric: tabular-nums; }
        html:not(.dark) .documents-wallet .wallet-actions { gap: 8px; padding-top: 6px; }
        html:not(.dark) .documents-wallet .wallet-actions > button,
        html:not(.dark) .documents-wallet .wallet-actions > a { min-height: 44px; }
        html:not(.dark) .documents-wallet .wallet-file { background: var(--wallet-tint); color: var(--wallet-ink); border-color: var(--wallet-tint); font-weight: 650; padding-inline: 14px; }
        html:not(.dark) .documents-wallet .wallet-link { background: var(--surface); color: var(--foreground); }
      `}</style>
      <header className="flex items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-medium">מסמכים</h1>
          <p className="text-sm text-muted-foreground mt-0.5">כרטיסים, אישורים והזמנות</p>
        </div>
        <button
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
          className="shrink-0 h-10 px-3 rounded-lg bg-[color:var(--terracotta)] text-white text-sm font-medium inline-flex items-center gap-1.5"
        >
          <Plus size={16} /> הוסף מסמך
        </button>
      </header>

      <div className="relative">
        <Search
          size={16}
          className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground"
        />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="חיפוש במסמכים"
          dir="rtl"
          aria-label="חיפוש מסמכים"
          className="h-11 w-full rounded-xl border border-input bg-card pr-10 pl-11 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-ring/20"
        />
        {searching && (
          <button
            type="button"
            aria-label="נקה חיפוש"
            onClick={() => setQuery("")}
            className="absolute left-0.5 top-1/2 flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X size={16} />
          </button>
        )}
      </div>

      <div className="flex gap-2" role="group" aria-label="סינון לפי תאריך">
        {DATE_FILTERS.map((f) => {
          const active = dateFilter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              aria-pressed={active}
              onClick={() => setDateFilter(f.key)}
              className={`h-8 px-3 inline-flex items-center rounded-full text-xs font-medium border transition-colors ${
                active
                  ? "bg-[color:var(--accent)] text-white border-[color:var(--accent)]"
                  : "bg-card text-muted-foreground border-border"
              }`}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      <div className="-mx-4 px-4 overflow-x-auto">
        <div className="flex gap-2 min-w-max">
          {FILTER_TYPES.map((t) => {
            const active = filter === t;
            const label = t === "all" ? "הכל" : <span className="inline-flex items-center gap-1.5"><CategoryIcon category={t} size={20} />{DOC_TYPE_META[t].label}</span>;
            return (
              <button
                key={t}
                onClick={() => setFilter(t)}
                className={`h-8 px-3 inline-flex items-center rounded-full text-xs font-medium border transition-colors ${
                  active
                    ? "bg-[color:var(--accent)] text-white border-[color:var(--accent)]"
                    : "bg-card text-muted-foreground border-border"
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {isLoading ? (
        <div className="py-10 text-center text-muted-foreground text-sm">טוען מסמכים...</div>
      ) : filtered.length === 0 ? (
        <div className="py-12 text-center space-y-3">
          <div className="text-5xl">{docs.length > 0 && searching ? "🔍" : "📄"}</div>
          <div className="text-sm text-muted-foreground">
            {docs.length === 0
              ? "אין מסמכים עדיין"
              : searching
                ? "לא נמצאו מסמכים התואמים לחיפוש"
                : dateFilter === "today"
                  ? "אין מסמכים להיום"
                  : dateFilter === "tomorrow"
                    ? "אין מסמכים למחר"
                    : "אין מסמכים בקטגוריה הזו"}
          </div>
          {docs.length > 0 && searching && (
            <button
              onClick={() => setQuery("")}
              className="inline-flex items-center gap-1.5 text-sm text-[color:var(--accent)]"
            >
              <X size={16} /> נקה חיפוש
            </button>
          )}
          {docs.length === 0 && (
            <button
              onClick={() => {
                setEditing(null);
                setFormOpen(true);
              }}
              className="inline-flex items-center gap-1.5 text-sm text-[color:var(--accent)]"
            >
              <Plus size={16} /> הוסף מסמך ראשון
            </button>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {filtered.map((d, i) => (
            <motion.div
              key={d.id}
              id={`doc-${d.id}`}
              className={focusDocId === d.id ? "rounded-2xl ring-2 ring-[color:var(--accent)] ring-offset-2 ring-offset-background" : undefined}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: i * 0.03 }}
            >
              <DocumentCard
                doc={d}
                onShowBarcode={() => setBarcodeDoc(d)}
                onEdit={() => {
                  setEditing(d);
                  setFormOpen(true);
                }}
                onDelete={async () => {
                  const ok = await askConfirm(deleteConfirmOpts(
                    `למחוק את "${d.title}"?`,
                    d.file_path
                      ? "המסמך והקובץ המצורף לו יימחקו. אי אפשר לבטל את המחיקה."
                      : "אפשר לבטל מיד אחרי המחיקה.",
                  ));
                  if (ok && assertOnline()) deleteDoc.mutate({ id: d.id, file_path: d.file_path });
                }}
              />
            </motion.div>
          ))}
        </div>
      )}

      {confirmDialog}
      <DocumentFormSheet
        open={formOpen}
        onOpenChange={setFormOpen}
        editing={editing}
        tripId={tripId}
      />
      <BarcodeSheet doc={barcodeDoc} onClose={() => setBarcodeDoc(null)} />
    </div>
  );
}

/* ---------- card ---------- */

function DocumentCard({
  doc,
  onShowBarcode,
  onEdit,
  onDelete,
}: {
  doc: TripDocument;
  onShowBarcode: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const externalUrl = safeExternalUrl(doc.external_url);
  const separateExternalUrl = externalUrl && externalUrl !== safeExternalUrl(doc.file_url) ? externalUrl : null;
  const paidBadge = doc.is_paid ? (
    <span className="text-[11px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 font-medium">
      ✓ שולם{doc.amount_ils ? ` · ${ils(Number(doc.amount_ils))}` : ""}
    </span>
  ) : (
    <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 font-medium">
      ממתין לתשלום{doc.amount_ils ? ` · ${ils(Number(doc.amount_ils))}` : ""}
    </span>
  );

  const actions = (
    <div className="wallet-actions flex flex-wrap items-center gap-2 pt-1">
      {doc.barcode_value && (
        <button
          onClick={onShowBarcode}
          className="h-10 px-4 rounded-full bg-[color:var(--terracotta)] text-white text-sm font-medium inline-flex items-center gap-1.5"
        >
          <QrCode size={16} /> הצג ברקוד
        </button>
      )}
      {doc.file_path && (
        <Button variant="outline"
          onClick={async () => {
            try {
              const r = await getDocumentFileUrl({ data: { documentId: doc.id } });
              window.open(r.url, "_blank", "noopener,noreferrer");
            } catch {
              toast.error("פתיחת הקובץ נכשלה");
            }
          }}
          className="wallet-file rounded-full"
        >
          <Paperclip size={15} /> פתח קובץ
        </Button>
      )}
      {!doc.file_path && doc.file_url && (
        <Button asChild variant="outline" className="wallet-file rounded-full"><a
          href={doc.file_url}
          target="_blank"
          rel="noopener noreferrer"
        >
          <Paperclip size={15} /> פתח קובץ
        </a></Button>
      )}
      {separateExternalUrl && (
        <Button asChild variant="outline" className="wallet-link h-11 rounded-full px-4"><a
          href={separateExternalUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          <ExternalLink size={15} /> פתח קישור
        </a></Button>
      )}
      <button
        onClick={onEdit}
        className="h-9 px-4 ms-auto rounded-full border border-border text-sm font-medium inline-flex items-center"
      >
        ערוך
      </button>
      <button
        onClick={onDelete}
        className="h-9 w-9 rounded-full border border-border text-muted-foreground inline-flex items-center justify-center"
        aria-label="מחק"
      >
        <Trash2 size={16} />
      </button>
    </div>
  );

  if (doc.type === "flight") {
    const parsed = parseSegments(doc.title);
    const codes = parsed?.codes ?? [];
    const stops = codes.length >= 3 ? codes.length - 2 : 0;
    return (
      <section data-type={doc.type} className="wallet-card rounded-2xl border border-border bg-card overflow-hidden">
        <div className="wallet-card-top px-4 pt-4 pb-3 bg-gradient-to-br from-[color:var(--accent)]/10 to-transparent">
          <div className="wallet-title-row flex items-center gap-2 text-sm font-medium flex-wrap">
            <CategoryIcon category="flight" size={28} />
            <span className="wallet-title truncate"><bdi>{parsed ? parsed.airline || "טיסה" : doc.title}</bdi></span>
            {stops > 0 && (
              <span className="ms-auto text-[10px] rounded-full px-2 py-0.5 bg-[color:var(--accent)]/15 text-[color:var(--accent)] font-medium">
                קונקשן · {stops} {stops === 1 ? "עצירה" : "עצירות"}
              </span>
            )}
          </div>
          {codes.length >= 2 && (
            <div className="mt-2 flex items-center gap-1 flex-wrap" dir="ltr">
              {codes.map((code, i) => (
                <span key={i} className="flex items-center gap-1">
                  <span className="text-lg font-bold tabular-nums leading-none">{code}</span>
                  {i < codes.length - 1 && (
                    <span className="flex items-center gap-1 text-muted-foreground">
                      <span className="w-3 border-t border-dashed border-border" />
                      <span className="text-sm" aria-hidden>→</span>
                      <span className="w-3 border-t border-dashed border-border" />
                    </span>
                  )}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="border-t border-dashed border-border" />
        <div className="px-4 py-3 space-y-2">
          <div className="wallet-meta flex items-center justify-between gap-2 flex-wrap text-xs">
            {doc.valid_date ? (
              <span className="wallet-date text-muted-foreground">📅 <bdi>{hebDate(doc.valid_date)}</bdi></span>
            ) : (
              <span />
            )}
            {paidBadge}
          </div>
          {doc.notes && <div className="wallet-notes text-xs text-muted-foreground line-clamp-2"><bdi>{doc.notes}</bdi></div>}
          {actions}
        </div>
      </section>
    );
  }


  if (doc.type === "hotel") {
    return (
      <section data-type={doc.type} className="wallet-card rounded-2xl border border-border bg-card overflow-hidden">
        <div className="wallet-card-top px-4 pt-4 pb-3 bg-gradient-to-br from-[color:var(--terracotta)]/10 to-transparent">
          <div className="wallet-title-row flex items-center gap-2 text-sm font-medium">
            <CategoryIcon category="hotel" size={28} />
            <span className="wallet-title truncate"><bdi>{doc.title}</bdi></span>
          </div>
          {doc.valid_date && (
            <div className="wallet-date text-xs text-muted-foreground mt-1">צ'ק-אין: <bdi>{hebDate(doc.valid_date)}</bdi></div>
          )}
        </div>
        <div className="border-t border-dashed border-border" />
        <div className="px-4 py-3 space-y-2">
          <div className="wallet-meta flex items-center justify-between gap-2 flex-wrap text-xs">
            {doc.notes ? (
              <span className="wallet-notes text-muted-foreground truncate max-w-[60%]"><bdi>{doc.notes}</bdi></span>
            ) : (
              <span />
            )}
            {paidBadge}
          </div>
          {actions}
        </div>
      </section>
    );
  }

  const meta = DOC_TYPE_META[doc.type];
  return (
    <section data-type={doc.type} className="wallet-card rounded-2xl border border-border bg-card px-4 py-3 space-y-2">
      <div className="wallet-title-row flex items-center gap-2 text-sm font-medium">
        <CategoryIcon category={doc.type} size={28} />
        <span className="wallet-title truncate"><bdi>{doc.title}</bdi></span>
      </div>
      {doc.notes && <div className="wallet-notes text-xs text-muted-foreground line-clamp-2"><bdi>{doc.notes}</bdi></div>}
      <div className="wallet-meta flex items-center justify-between gap-2 flex-wrap text-xs">
        {doc.valid_date ? (
          <span className="wallet-date text-muted-foreground">📅 <bdi>{hebDate(doc.valid_date)}</bdi></span>
        ) : (
          <span />
        )}
        {paidBadge}
      </div>
      {actions}
    </section>
  );
}

function parseSegments(title: string): { codes: string[]; airline: string } | null {
  const codes = title.match(/\b[A-Z]{3}\b/g) ?? [];
  if (codes.length < 2) return null;
  // Remove all matched codes and common separators to derive airline label
  let airline = title;
  for (const c of codes) airline = airline.replace(c, "");
  airline = airline.replace(/[→\->—·|,]/g, " ").replace(/\s+/g, " ").trim();
  return { codes, airline };
}


/* ---------- barcode sheet ---------- */

function BarcodeSheet({ doc, onClose }: { doc: TripDocument | null; onClose: () => void }) {
  return (
    <BottomSheet open={!!doc} onOpenChange={(o) => !o && onClose()} title={doc?.title}>
      {doc && (
        <div className="flex flex-col items-center gap-4 py-4 bg-white rounded-xl px-4">
          <div className="text-sm font-medium text-neutral-900 text-center">{doc.title}</div>
          <div className="p-4 bg-white rounded-lg">
            {doc.barcode_value ? (
              doc.barcode_type === "barcode128" ? (
                <Barcode value={doc.barcode_value} format="CODE128" height={90} displayValue />
              ) : (
                <QRCodeSVG value={doc.barcode_value} size={260} level="M" />
              )
            ) : (
              <div className="text-sm text-neutral-500">אין ערך ברקוד</div>
            )}
          </div>
          <div className="text-xs text-neutral-500 text-center">💡 הגברת בהירות מסך מלאה לסריקה טובה יותר</div>
        </div>
      )}
    </BottomSheet>
  );
}

/* ---------- form sheet ---------- */

const BUCKET = "rec-photos";
const TEN_YEARS = 60 * 60 * 24 * 365 * 10;
const MAX_BYTES = 10 * 1024 * 1024;

function safeExternalUrl(raw: string | null | undefined): string | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Human label for an attached file: fresh upload name, else a derived basename (opaque storage ids stay generic). */
function fileDisplayName(editing: TripDocument | null, fileName: string | null): string {
  return fileName || fileBasename(editing?.file_path, editing?.file_url) || "קובץ מצורף";
}

function mimeLabel(mime: string | null | undefined): string | null {
  if (!mime) return null;
  if (mime === "application/pdf") return "PDF";
  if (mime.startsWith("image/")) return "תמונה";
  return mime;
}

function fmtSize(bytes: number | null | undefined): string | null {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function DocumentFormSheet({
  open,
  onOpenChange,
  editing,
  tripId,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editing: TripDocument | null;
  tripId: string | undefined;
}) {
  const add = useAddDocument(tripId);
  const update = useUpdateDocument(tripId);
  const fileInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const [type, setType] = useState<DocumentType>(editing?.type ?? "flight");
  const [title, setTitle] = useState(editing?.title ?? "");
  const [validDate, setValidDate] = useState(editing?.valid_date ?? "");
  const [notes, setNotes] = useState(editing?.notes ?? "");
  const [barcodeValue, setBarcodeValue] = useState(editing?.barcode_value ?? "");
  const [barcodeType, setBarcodeType] = useState<BarcodeType>(editing?.barcode_type ?? "qr");
  const [fileUrl, setFileUrl] = useState<string | null>(editing?.file_url ?? null);
  const [externalUrl, setExternalUrl] = useState<string>(editing?.external_url ?? "");
  const [externalUrlError, setExternalUrlError] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [uploadMeta, setUploadMeta] = useState<{ mime: string | null; size: number | null }>({ mime: null, size: null });
  const [detached, setDetached] = useState(false);
  const [amount, setAmount] = useState<string>(editing?.amount_ils != null ? String(editing.amount_ils) : "");
  const [isPaid, setIsPaid] = useState(editing?.is_paid ?? false);

  // Reset when editing target changes / sheet reopens
  useEffect(() => {
    if (!open) return;
    setType(editing?.type ?? "flight");
    setTitle(editing?.title ?? "");
    setValidDate(editing?.valid_date ?? "");
    setNotes(editing?.notes ?? "");
    setBarcodeValue(editing?.barcode_value ?? "");
    setBarcodeType(editing?.barcode_type ?? "qr");
    setFileUrl(editing?.file_url ?? null);
    setExternalUrl(editing?.external_url ?? "");
    setExternalUrlError(null);
    setFileName(null);
    setUploadMeta({ mime: null, size: null });
    setDetached(false);
    setAmount(editing?.amount_ils != null ? String(editing.amount_ils) : "");
    setIsPaid(editing?.is_paid ?? false);
  }, [open, editing?.id]);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > MAX_BYTES) {
      toast.error("קובץ גדול מדי (מקסימום 10MB)");
      return;
    }
    setUploading(true);
    try {
      const ext = (file.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
      const path = `documents/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await supabase.storage
        .from(BUCKET)
        .upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
      if (upErr) throw upErr;
      const { data: signed, error: signErr } = await supabase.storage
        .from(BUCKET)
        .createSignedUrl(path, TEN_YEARS);
      if (signErr || !signed?.signedUrl) throw signErr ?? new Error("Failed to sign URL");
      setFileUrl(signed.signedUrl);
      setFileName(file.name);
      setUploadMeta({ mime: file.type || null, size: file.size });
      setDetached(false);
      toast.success("✅ הקובץ הועלה");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "שגיאה בהעלאה");
    } finally {
      setUploading(false);
    }
  }

  async function handleSave() {
    if (!assertOnline()) return;
    if (!title.trim()) {
      toast.error("יש להזין כותרת");
      return;
    }
    const trimmedUrl = externalUrl.trim();
    if (trimmedUrl && !safeExternalUrl(trimmedUrl)) {
      setExternalUrlError("יש להזין קישור תקין שמתחיל ב-http או https");
      return;
    }
    const payload: DocumentInput = {
      title: title.trim(),
      type,
      valid_date: validDate || null,
      notes: notes.trim() || null,
      barcode_value: barcodeValue.trim() || null,
      barcode_type: barcodeValue.trim() ? barcodeType : null,
      file_url: fileUrl,
      external_url: trimmedUrl ? safeExternalUrl(trimmedUrl) : null,
      amount_ils: amount ? Number(amount) : null,
      is_paid: isPaid,
    };
    if (editing) {
      // Clearing notes (or the title, which is required anyway) asks first.
      if (!(await emptied.check(emptiedFields(editing, diffPatch(editing, { title: payload.title, notes: payload.notes }).patch)))) return;
    }
    const fileChanged = !!editing?.file_path && (detached || !!fileUrl);
    try {
      // Detach or replace: unlink the previous private file via the secure path (the stored object is kept).
      if (editing?.file_path && (detached || fileUrl)) {
        const { data: det, error: detErr } = await supabase.rpc("detach_document_file", { _document_id: editing.id } as never);
        if (detErr || (det as { status?: string } | null)?.status !== "ok") throw new Error("ניתוק הקובץ הקודם נכשל");
      }
      if (editing) {
        await update.mutateAsync({ id: editing.id, patch: payload, prevIsPaid: editing.is_paid, undoable: !fileChanged });
      } else {
        await add.mutateAsync(payload);
      }
      onOpenChange(false);
    } catch {
      /* toast already shown */
    }
  }

  const busy = add.isPending || update.isPending || uploading;
  const emptied = useEmptiedGuard();
  const dirty = open && (detached || !!fileName || isDirty(
    {
      type: editing?.type ?? "flight", title: editing?.title ?? "", validDate: editing?.valid_date ?? "",
      notes: editing?.notes ?? "", barcodeValue: editing?.barcode_value ?? "",
      externalUrl: editing?.external_url ?? "",
      amount: editing?.amount_ils != null ? String(editing.amount_ils) : "", isPaid: editing?.is_paid ?? false,
    },
    { type, title, validDate, notes, barcodeValue, externalUrl, amount, isPaid },
  ));

  const hasFile = !detached && !!(fileUrl || editing?.file_path);
  const displayName = fileDisplayName(editing, fileName);
  const metaLabel = [
    fileName ? mimeLabel(uploadMeta.mime) : mimeLabel(editing?.file_mime),
    fileName ? fmtSize(uploadMeta.size) : fmtSize(editing?.file_size),
  ].filter(Boolean).join(" · ");

  async function openFile() {
    try {
      if (editing?.file_path && !fileUrl) {
        const r = await getDocumentFileUrl({ data: { documentId: editing.id } });
        window.open(r.url, "_blank", "noopener,noreferrer");
      } else if (fileUrl) {
        window.open(fileUrl, "_blank", "noopener,noreferrer");
      }
    } catch {
      toast.error("פתיחת הקובץ נכשלה");
    }
  }

  function onDetach() {
    if (!window.confirm("להסיר את הקובץ מהמסמך? הקובץ ינותק מהרשומה רק אחרי שמירת הטופס.")) return;
    setDetached(true);
    setFileUrl(null);
    setFileName(null);
    setUploadMeta({ mime: null, size: null });
  }

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange} title={editing ? "עריכת מסמך" : "מסמך חדש"}>
      <SheetDirty dirty={dirty} />
      {emptied.dialog}
      <div className="flex flex-col gap-4 pb-24">
        <div>
          <label className="text-xs text-muted-foreground mb-1.5 block">סוג מסמך</label>
          <div className="flex flex-wrap gap-1.5">
            {(Object.keys(DOC_TYPE_META) as DocumentType[]).map((t) => {
              const active = type === t;
              return (
                <button
                  key={t}
                  onClick={() => setType(t)}
                  className={`h-8 px-2.5 rounded-lg text-xs border transition-colors ${
                    active
                      ? "bg-[color:var(--accent)] text-white border-[color:var(--accent)]"
                      : "bg-background text-foreground border-input"
                  }`}
                >
                  <span className="inline-flex items-center gap-1.5"><CategoryIcon category={t} size={20} />{DOC_TYPE_META[t].label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <Field label="כותרת">
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="טיסה TLV→NRT, Hotel RIO Shinjuku..."
            className="w-full h-11 rounded-lg border border-input bg-background px-3 text-sm"
          />
          {type === "flight" && (
            <div className="mt-1 text-[11px] text-muted-foreground">
              לטיסת קונקשן: כתוב את כל היעדים ברצף, למשל TLV→DXB→NRT
            </div>
          )}
        </Field>


        <Field label="תאריך (אופציונלי)">
          <DateField value={validDate} onChange={setValidDate} />
        </Field>

        <Field label="הערות (מספר טיסה, קוד אישור...)">
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={2}
            className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm resize-none"
          />
        </Field>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs text-muted-foreground">ברקוד / QR (אופציונלי)</label>
            <div className="flex bg-muted rounded-md p-0.5">
              <button
                onClick={() => setBarcodeType("qr")}
                className={`px-2 h-6 text-[11px] rounded ${barcodeType === "qr" ? "bg-card shadow-sm" : "text-muted-foreground"}`}
              >
                QR
              </button>
              <button
                onClick={() => setBarcodeType("barcode128")}
                className={`px-2 h-6 text-[11px] rounded ${barcodeType === "barcode128" ? "bg-card shadow-sm" : "text-muted-foreground"}`}
              >
                ברקוד
              </button>
            </div>
          </div>
          <input
            value={barcodeValue}
            onChange={(e) => setBarcodeValue(e.target.value)}
            placeholder="הכנס ערך לברקוד..."
            dir="ltr"
            className="w-full h-11 rounded-lg border border-input bg-background px-3 text-sm"
          />
        </div>

        <Field label="קובץ מצורף (PDF/תמונה, עד 10MB)">
          <input
            ref={fileInput}
            type="file"
            accept="image/*,application/pdf"
            className="hidden"
            onChange={onFile}
          />
          {hasFile ? (
            <div className="space-y-2">
              <div className="flex items-center gap-2 rounded-lg border border-input bg-background px-3 py-2">
                <Paperclip size={14} className="shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p dir="auto" className="truncate text-start text-sm font-medium">{displayName}</p>
                  {metaLabel && <p className="text-[11px] text-muted-foreground">{metaLabel}</p>}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={openFile}
                  className="h-11 flex-1 rounded-lg border border-input text-sm font-medium inline-flex items-center justify-center gap-1.5"
                >
                  <ExternalLink size={14} /> פתח קובץ
                </button>
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  disabled={uploading}
                  className="h-11 flex-1 rounded-lg border border-input text-sm font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {uploading ? <Loader2 className="animate-spin" size={14} /> : <Upload size={14} />}
                  החלף
                </button>
                <button
                  type="button"
                  onClick={onDetach}
                  className="h-11 flex-1 rounded-lg border border-input text-sm font-medium text-[color:var(--accent-2)] inline-flex items-center justify-center gap-1.5"
                >
                  <X size={14} /> הסר
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={uploading}
              className="w-full h-11 rounded-lg border border-dashed border-input bg-background text-sm inline-flex items-center justify-center gap-2 text-muted-foreground disabled:opacity-50"
            >
              {uploading ? <Loader2 className="animate-spin" size={16} /> : <Upload size={16} />}
              העלה קובץ
            </button>
          )}
        </Field>

        <Field label="קישור שימושי (אופציונלי)">
          <input
            type="url"
            dir="ltr"
            value={externalUrl}
            onChange={(e) => {
              setExternalUrl(e.target.value);
              if (externalUrlError) setExternalUrlError(null);
            }}
            placeholder="https://..."
            className="w-full h-11 rounded-lg border border-input bg-background px-3 text-sm"
          />
          {externalUrlError && (
            <p className="mt-1.5 text-xs text-[color:var(--accent-2)]">{externalUrlError}</p>
          )}
        </Field>

        <Field label="סכום ששולם ב-₪ (אופציונלי)">
          <input
            type="number"
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            placeholder="0"
            className="w-full h-11 rounded-lg border border-input bg-background px-3 text-sm tabular-nums"
          />
        </Field>

        <label className="flex items-center justify-between gap-3 h-11 rounded-lg border border-input bg-background px-3">
          <span className="text-sm">שולם?</span>
          <input
            type="checkbox"
            checked={isPaid}
            onChange={(e) => setIsPaid(e.target.checked)}
            className="w-11 h-6 accent-[color:var(--accent)]"
          />
        </label>
      </div>

      <div className="sticky bottom-0 -mx-5 px-5 pt-3 pb-4 bg-card border-t border-border">
        <button
          onClick={handleSave}
          disabled={busy}
          className="w-full h-12 rounded-lg bg-[color:var(--terracotta)] text-white font-medium disabled:opacity-60 inline-flex items-center justify-center gap-2"
        >
          {busy && <Loader2 className="animate-spin" size={16} />}
          {editing ? "שמור שינויים" : "הוסף מסמך"}
        </button>
      </div>
    </BottomSheet>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="text-xs text-muted-foreground mb-1.5 block">{label}</label>
      {children}
    </div>
  );
}
