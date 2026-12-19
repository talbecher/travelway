import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Copy, KeyRound, Sparkles, ChevronDown } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useAuth } from "@/hooks/use-auth";
import { useTripsList } from "@/hooks/use-trips-list";
import { useActiveTripId } from "@/hooks/use-active-trip";
import { createApiToken, listApiTokens, revokeApiToken } from "@/lib/api-tokens.functions";
import {
  AI_CONNECT_INTRO, CONNECT_CARDS, MCP_URL, connectionPermsHe, relativeDayHe, splitTokens, type TokenRow,
} from "@/lib/ai-connect";

export const Route = createFileRoute("/ai-access")({
  head: () => ({
    meta: [
      { title: "חיבור AI · TravelWay" },
      { name: "description", content: "חיבור Claude או ChatGPT לטיול: עוזר אישי שמציע שינויים שתאשרו באפליקציה" },
      { property: "og:title", content: "חיבור AI · TravelWay" },
      { property: "og:description", content: "חיבור Claude או ChatGPT לטיול" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AiAccessPage,
});

const fmt = (s: string | null) => (s ? new Date(s).toLocaleDateString("he-IL") : "—");

function AiAccessPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const activeTripId = useActiveTripId();
  const { data: trips = [] } = useTripsList(user?.id);
  const list = useServerFn(listApiTokens);
  const create = useServerFn(createApiToken);
  const revoke = useServerFn(revokeApiToken);
  const tokens = useQuery({ queryKey: ["api-tokens", user?.id], enabled: !!user, queryFn: () => list() });

  const [label, setLabel] = useState("ChatGPT");
  const [tripId, setTripId] = useState<string>("");
  const [days, setDays] = useState<30 | 90 | 365>(90);
  const [canPropose, setCanPropose] = useState(false);
  const [canProposeChecklist, setCanProposeChecklist] = useState(false);
  const [canUploadDocuments, setCanUploadDocuments] = useState(false);
  const [canProposeItinerary, setCanProposeItinerary] = useState(false);
  const [canProposeExpenses, setCanProposeExpenses] = useState(false);
  const [readMode, setReadMode] = useState<"all" | "checklist">("all");
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
  const scope = tripId || activeTripId || "";
  const [disconnecting, setDisconnecting] = useState<TokenRow | null>(null);
  const { connections, keys } = splitTokens(tokens.data ?? [], Date.now());

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const one = scope !== "all";
      const r = await create({ data: {
        label, tripId: one ? scope || null : null, days,
        canPropose: canPropose && one && readMode === "all",
        canProposeChecklist: canProposeChecklist && one,
        canUploadDocuments: canUploadDocuments && one,
        canProposeItinerary: canProposeItinerary && one && readMode === "all",
        canProposeExpenses: canProposeExpenses && one && readMode === "all",
        readMode: one ? readMode : "all",
      } });
      setShown(r.token);
      qc.invalidateQueries({ queryKey: ["api-tokens"] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "יצירת הטוקן נכשלה");
    } finally {
      setBusy(false);
    }
  }

  async function onRevoke(id: string) {
    try {
      await revoke({ data: { id } });
      qc.invalidateQueries({ queryKey: ["api-tokens"] });
      toast.success("הטוקן בוטל");
    } catch {
      toast.error("הביטול נכשל");
    }
  }

  async function onDisconnect(id: string) {
    try {
      await revoke({ data: { id } });
      qc.invalidateQueries({ queryKey: ["api-tokens"] });
      toast.success("החיבור נותק");
    } catch {
      toast.error("הניתוק נכשל");
    }
  }

  if (!user) return <p className="p-6 text-center text-muted-foreground">יש להתחבר כדי לנהל גישת AI.</p>;

  return (
    <div className="mx-auto max-w-xl space-y-6 p-4" dir="rtl">
      <header className="space-y-2">
        <h1 className="flex items-center gap-2 text-xl font-bold"><Sparkles size={20} /> חיבור AI</h1>
        <p className="text-sm text-muted-foreground">{AI_CONNECT_INTRO}</p>
      </header>

      {connections.length > 0 && (
        <ConnectionsList connections={connections} onDisconnect={(t) => setDisconnecting(t)} />
      )}

      <section className="space-y-3" aria-label="איך מתחברים">
        {connections.length > 0 && <h2 className="font-semibold">חיבור נוסף</h2>}
        {CONNECT_CARDS.map((c) => (
          <ConnectCardView key={c.id} card={c} prominent={connections.length === 0} />
        ))}
      </section>

      <details className="group rounded-xl border border-border bg-card" open={!!shown}>
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 p-4 text-sm font-semibold">
          <span className="flex items-center gap-2"><KeyRound size={16} /> מתקדם: מפתח ידני</span>
          <ChevronDown size={18} className="transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="space-y-6 border-t border-border p-4">
      <p className="text-sm text-muted-foreground">
        למי שרוצה MCP Inspector או GPT מותאם. כברירת מחדל המפתח נותן גישת קריאה בלבד. אם תאפשרו הגשת הצעות, הצ׳אט יוכל לשמור הצעה, והיא תחכה לאישור שלכם.
      </p>

      {shown && (
        <div className="space-y-2 rounded-xl border border-primary bg-card p-4" role="alert">
          <p className="text-sm font-semibold">העתיקו את הטוקן עכשיו — הוא לא יוצג שוב.</p>
          <code className="block break-all rounded bg-muted p-2 text-xs" dir="ltr">{shown}</code>
          <div className="flex gap-2">
            <button type="button" className="flex h-11 items-center gap-1 rounded-lg bg-primary px-4 text-primary-foreground"
              onClick={async () => { try { await navigator.clipboard.writeText(shown); toast.success("הועתק"); } catch { toast.error("ההעתקה נכשלה"); } }}>
              <Copy size={16} /> העתק
            </button>
            <button type="button" className="h-11 rounded-lg border border-border px-4" onClick={() => setShown(null)}>סיימתי</button>
          </div>
        </div>
      )}

      <form onSubmit={onCreate} className="space-y-3 rounded-xl border border-border bg-card p-4">
        <label className="block text-sm">שם הטוקן
          <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} required
            className="mt-1 h-11 w-full rounded-lg border border-input bg-background px-3" />
        </label>
        <label className="block text-sm">טיול
          <select value={scope} onChange={(e) => setTripId(e.target.value)}
            className="mt-1 h-11 w-full rounded-lg border border-input bg-background px-3">
            {trips.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
            <option value="all">כל הטיולים שלי (צריך לציין טיול בכל בקשה)</option>
          </select>
        </label>
        <label className="block text-sm">תוקף
          <select value={days} onChange={(e) => setDays(Number(e.target.value) as 30 | 90 | 365)}
            className="mt-1 h-11 w-full rounded-lg border border-input bg-background px-3">
            <option value={30}>30 ימים</option>
            <option value={90}>90 ימים</option>
            <option value={365}>שנה</option>
          </select>
        </label>
        {scope !== "all" && (
          <label className="block text-sm">מה הצ׳אט יוכל לקרוא
            <select value={readMode} onChange={(e) => setReadMode(e.target.value as "all" | "checklist")}
              className="mt-1 h-11 w-full rounded-lg border border-input bg-background px-3">
              <option value="all">את כל הטיול</option>
              <option value="checklist">רק את הצ׳ק־ליסט</option>
            </select>
          </label>
        )}
        <label className="flex min-h-11 items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 h-5 w-5" checked={canPropose && scope !== "all" && readMode === "all"} disabled={scope === "all" || readMode !== "all"}
            onChange={(e) => setCanPropose(e.target.checked)} />
          <span>
            מותר להגיש הצעות להחלפת יום
            <span className="block text-xs text-muted-foreground">
              הצ׳אט יוכל רק לשמור הצעה. שום דבר לא משתנה עד שתאשרו אותה באפליקציה. זמין רק לטוקן של טיול אחד שקורא את כל הטיול.
            </span>
          </span>
        </label>
        <label className="flex min-h-11 items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 h-5 w-5" checked={canProposeChecklist && scope !== "all"} disabled={scope === "all"}
            onChange={(e) => setCanProposeChecklist(e.target.checked)} />
          <span>
            מותר להציע שינויים בצ׳ק־ליסט
            <span className="block text-xs text-muted-foreground">הוספה, עדכון וסימון כבוצע — רק אחרי אישור שלכם באפליקציה.</span>
          </span>
        </label>
        <label className="flex min-h-11 items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 h-5 w-5" checked={canUploadDocuments && scope !== "all"} disabled={scope === "all"}
            onChange={(e) => setCanUploadDocuments(e.target.checked)} />
          <span>
            מותר להציע מסמכים
            <span className="block text-xs text-muted-foreground">הוספה או עדכון של מסמך — רק אחרי אישור שלכם באפליקציה. את הקובץ עצמו מצרפים באפליקציה, לא בצ׳אט.</span>
          </span>
        </label>
        <label className="flex min-h-11 items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 h-5 w-5" checked={canProposeItinerary && scope !== "all" && readMode === "all"} disabled={scope === "all" || readMode !== "all"}
            onChange={(e) => setCanProposeItinerary(e.target.checked)} />
          <span>
            מותר להציע הוספה ועדכון של תחנות במסלול
            <span className="block text-xs text-muted-foreground">עד 10 תחנות בהצעה, בלי מחיקה ובלי לגעת בתחנות מוזמנות או במלונות — רק אחרי אישור שלכם.</span>
          </span>
        </label>
        <label className="flex min-h-11 items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1 h-5 w-5" checked={canProposeExpenses && scope !== "all" && readMode === "all"} disabled={scope === "all" || readMode !== "all"}
            onChange={(e) => setCanProposeExpenses(e.target.checked)} />
          <span>
            מותר להציע הוצאות
            <span className="block text-xs text-muted-foreground">הוספה ועדכון של הוצאות, בלי מחיקה ובלי שינוי תקציב — רק אחרי אישור שלכם.</span>
          </span>
        </label>
        <button type="submit" disabled={busy || !scope}
          className="h-11 w-full rounded-lg bg-primary font-semibold text-primary-foreground disabled:opacity-60">
          {busy ? "יוצר…" : "צור טוקן"}
        </button>
      </form>

      <section className="space-y-2">
        <h2 className="font-semibold">מפתחות קיימים</h2>
        {tokens.isLoading && <p className="text-sm text-muted-foreground">טוען…</p>}
        {!tokens.isLoading && keys.length === 0 && <p className="text-sm text-muted-foreground">אין מפתחות עדיין.</p>}
        <ul className="space-y-2">
          {keys.map((t) => {
            const expired = new Date(t.expires_at) <= new Date();
            const state = t.revoked_at ? "בוטל" : expired ? "פג תוקף" : "פעיל";
            const perms = [
              t.scopes?.includes("read") ? "קריאה" : t.scopes?.includes("read_checklist") ? "קריאת צ׳ק־ליסט" : null,
              t.scopes?.includes("propose_day") ? "הצעות יום" : null,
              t.scopes?.includes("propose_checklist") ? "הצעות צ׳ק־ליסט" : null,
              t.scopes?.includes("upload_documents") ? "הצעות מסמכים" : null,
              t.scopes?.includes("propose_itinerary") ? "הצעות מסלול" : null,
              t.scopes?.includes("propose_expenses") ? "הצעות הוצאות" : null,
            ].filter(Boolean).join(" + ");
            return (
              <li key={t.id} className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{t.label} · <span className="text-muted-foreground">{state}</span>
                    {perms && <span className="text-muted-foreground"> · {perms}</span>}</p>
                  <p className="text-xs text-muted-foreground">
                    {t.trip_id ? `טיול: ${t.trip_title ?? "לא זמין"}` : "כל הטיולים"} · נוצר {fmt(t.created_at)} · שימוש אחרון {fmt(t.last_used_at)} · תוקף עד {fmt(t.expires_at)}
                  </p>
                </div>
                {!t.revoked_at && !expired && (
                  <button type="button" onClick={() => onRevoke(t.id)}
                    className="h-11 shrink-0 rounded-lg border border-destructive px-3 text-destructive">בטל</button>
                )}
              </li>
            );
          })}
        </ul>
      </section>
        </div>
      </details>

      <AlertDialog open={!!disconnecting} onOpenChange={(o) => !o && setDisconnecting(null)}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>לנתק את {disconnecting?.label}?</AlertDialogTitle>
            <AlertDialogDescription>
              ה-AI לא יוכל יותר לקרוא את הטיול או להציע שינויים. הצעות שכבר נשמרו ולא אושרו יפסיקו לעבוד. אפשר להתחבר שוב בכל רגע.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="h-11">ביטול</AlertDialogCancel>
            <AlertDialogAction className="h-11 bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => { const t = disconnecting; setDisconnecting(null); if (t) void onDisconnect(t.id); }}>
              נתק
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("הכתובת הועתקה");
  } catch {
    toast.error("ההעתקה נכשלה");
  }
}

function ConnectCardView({ card, prominent }: { card: (typeof CONNECT_CARDS)[number]; prominent: boolean }) {
  return (
    <div className={`space-y-3 rounded-xl border bg-card p-4 ${prominent ? "border-primary shadow-sm" : "border-border"}`}>
      <h3 className="text-base font-semibold">{card.title}</h3>
      <div className="space-y-1">
        <div className="text-xs text-muted-foreground">העתיקו את הכתובת</div>
        <div className="flex items-center gap-2">
          <code dir="ltr" className="min-w-0 flex-1 truncate rounded-lg bg-muted px-3 py-2.5 text-xs">{MCP_URL}</code>
          <button type="button" onClick={() => copyText(MCP_URL)} aria-label={`העתקת הכתובת ל-${card.title}`}
            className="flex h-11 shrink-0 items-center gap-1 rounded-lg bg-primary px-3 text-sm text-primary-foreground">
            <Copy size={16} /> העתק
          </button>
        </div>
      </div>
      <ol className="space-y-2 text-sm">
        {card.steps.map((step, i) => (
          <li key={i} className="flex gap-2">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold">{i + 1}</span>
            <span className="pt-0.5">{step}</span>
          </li>
        ))}
      </ol>
      {card.note && <p className="text-xs text-muted-foreground">{card.note}</p>}
    </div>
  );
}

function ConnectionsList({ connections, onDisconnect }: { connections: TokenRow[]; onDisconnect: (t: TokenRow) => void }) {
  const now = Date.now();
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">החיבורים שלכם</h2>
      <ul className="space-y-2">
        {connections.map((t) => (
          <li key={t.id} className="flex items-center justify-between gap-2 rounded-xl border border-border bg-card p-3 text-sm">
            <div className="min-w-0">
              <p className="font-medium"><bdi>{t.label}</bdi> · <span className="text-muted-foreground">{t.trip_title ?? "טיול לא זמין"}</span></p>
              <p className="text-xs text-muted-foreground">
                {connectionPermsHe(t.scopes ?? [])} · התחבר {relativeDayHe(t.created_at, now)} · שימוש אחרון {relativeDayHe(t.last_used_at, now)}
              </p>
            </div>
            <button type="button" onClick={() => onDisconnect(t)}
              className="h-11 shrink-0 rounded-lg border border-destructive px-3 text-destructive">נתק</button>
          </li>
        ))}
      </ul>
    </section>
  );
}
