import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/hooks/use-auth";
import { useTripsList } from "@/hooks/use-trips-list";
import { useActiveTripId } from "@/hooks/use-active-trip";
import { SignInScreen } from "@/components/SignInScreen";
import { approveOAuthConsent, getOAuthConsent } from "@/lib/oauth.functions";
import { DEFAULT_CONSENT, queryToParams, type ConsentChoice } from "@/lib/oauth";
import { clearPendingOAuth, savePendingOAuth } from "@/lib/pending-oauth";

// OAuth consent for AI connectors (Claude, ChatGPT). Rendered outside the app shell; signs in
// first when needed and comes back here (pending-oauth.ts). Every check runs again on the server
// when the user answers.
export const Route = createFileRoute("/oauth/authorize")({
  component: OAuthAuthorize,
  head: () => ({ meta: [{ title: "חיבור AI · TravelWay" }, { name: "robots", content: "noindex" }] }),
});

const OPTIONS: Array<{ key: keyof ConsentChoice; label: string }> = [
  { key: "itinerary", label: "להציע שינויים במסלול" },
  { key: "checklist", label: "להציע משימות לצ'קליסט" },
  { key: "expenses", label: "להציע הוצאות" },
  { key: "documents", label: "להעלות מסמכים" },
];

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div dir="rtl" className="min-h-screen min-h-dvh bg-background text-foreground flex items-start justify-center px-5 py-10">
      <div className="w-full max-w-sm space-y-5">{children}</div>
    </div>
  );
}

function Message({ icon, title, text }: { icon: string; title: string; text: string }) {
  return (
    <Shell>
      <div className="text-center space-y-3 pt-10">
        <div className="text-4xl">{icon}</div>
        <h1 className="text-xl font-medium">{title}</h1>
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
    </Shell>
  );
}

function OAuthAuthorize() {
  const { user, loading } = useAuth();
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const params = useMemo(() => queryToParams(searchStr), [searchStr]);

  useEffect(() => {
    if (loading) return;
    if (!user) savePendingOAuth(`${pathname}${searchStr}`);
    else clearPendingOAuth(); // here now: never bounce back to this page again
  }, [loading, user, pathname, searchStr]);

  if (loading) return <div className="min-h-screen bg-background" />;
  if (!user) return <SignInScreen />;
  if (!params) return <Message icon="🔗" title="הקישור לא תקין" text="חזרו לצ'אט ונסו לחבר שוב." />;
  return <Consent params={params} userId={user.id} />;
}

function Consent({ params, userId }: { params: Record<string, string>; userId: string }) {
  const getInfo = useServerFn(getOAuthConsent);
  const answer = useServerFn(approveOAuthConsent);
  const info = useQuery({ queryKey: ["oauth-consent", params], queryFn: () => getInfo({ data: { params } }), retry: false, staleTime: Infinity });
  const { data: trips = [], isLoading: tripsLoading } = useTripsList(userId);
  const activeTripId = useActiveTripId();
  const [tripId, setTripId] = useState<string>("");
  const [choice, setChoice] = useState<ConsentChoice>(DEFAULT_CONSENT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (tripId || !trips.length) return;
    setTripId(trips.some((t) => t.id === activeTripId) ? activeTripId : trips[trips.length - 1].id);
  }, [trips, activeTripId, tripId]);

  const d = info.data;
  useEffect(() => {
    if (d?.kind === "redirect") window.location.replace(d.url);
  }, [d]);

  if (info.isLoading || tripsLoading || d?.kind === "redirect") {
    return <Message icon="✨" title="רק רגע" text="בודקים את בקשת החיבור..." />;
  }
  if (info.isError || d?.kind === "unavailable") return <Message icon="⏳" title="משהו השתבש" text="נסו שוב בעוד רגע." />;
  if (!d || d.kind === "fatal") {
    return <Message icon="🔗" title="בקשת החיבור לא תקינה" text="לא שלחנו אתכם לשום מקום. חזרו לצ'אט ונסו לחבר שוב." />;
  }
  if (!trips.length) return <Message icon="🧳" title="עוד אין לכם טיול" text="צרו טיול באפליקציה ואז חברו את ה-AI." />;

  async function submit(decision: "approve" | "deny") {
    setBusy(true);
    setError("");
    try {
      const r = await answer({ data: { params, decision, tripId: tripId || null, choice } });
      if ("url" in r) {
        window.location.replace(r.url);
        return;
      }
      setError(r.error === "no_trip" ? "הטיול הזה לא זמין. בחרו טיול אחר." : "משהו השתבש. נסו שוב.");
    } catch {
      setError("משהו השתבש. נסו שוב.");
    }
    setBusy(false);
  }

  return (
    <Shell>
      <h1 className="text-xl font-medium leading-snug">
        <bdi>{d.clientName}</bdi> מבקש גישה לטיול שלכם
      </h1>

      <div className="rounded-xl border-2 border-[color:var(--terracotta)] p-4 text-center">
        <div className="text-xs text-muted-foreground">אחרי האישור תחזרו אל</div>
        <div dir="ltr" className="mt-1 text-lg font-semibold break-all">{d.redirectHost}</div>
      </div>

      {d.loopback && (
        <div role="alert" className="rounded-xl border border-red-500 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-300">
          ⚠️ החיבור הזה חוזר לתוכנה על המחשב הזה (localhost), לא ל-Claude או ל-ChatGPT באתר. אשרו רק אם אתם עצמכם הפעלתם אותה עכשיו, למשל Claude Code.
        </div>
      )}

      <label className="block space-y-1">
        <span className="text-sm font-medium">טיול</span>
        <select value={tripId} onChange={(e) => setTripId(e.target.value)} className="w-full h-11 rounded-lg border border-border bg-card px-3 text-sm">
          {trips.map((t) => (
            <option key={t.id} value={t.id}>{t.title}</option>
          ))}
        </select>
      </label>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium mb-1">ה-AI יוכל</legend>
        <label className="flex items-center gap-3 min-h-11 text-sm opacity-80">
          <input type="checkbox" checked disabled className="h-5 w-5" />
          <span>לקרוא את הטיול (נדרש)</span>
        </label>
        {OPTIONS.map((o) => (
          <label key={o.key} className="flex items-center gap-3 min-h-11 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={choice[o.key]} onChange={(e) => setChoice({ ...choice, [o.key]: e.target.checked })} />
            <span>{o.label}</span>
          </label>
        ))}
      </fieldset>

      <p className="rounded-lg bg-card border border-border p-3 text-sm">שום דבר לא משתנה בלי אישור שלכם באפליקציה.</p>

      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}

      <div className="flex gap-3">
        <button onClick={() => submit("approve")} disabled={busy || !tripId} className="flex-1 h-12 rounded-lg bg-[color:var(--terracotta)] text-white font-medium disabled:opacity-50">
          אשר
        </button>
        <button onClick={() => submit("deny")} disabled={busy} className="flex-1 h-12 rounded-lg border border-border font-medium disabled:opacity-50">
          בטל
        </button>
      </div>
      <p className="text-xs text-muted-foreground text-center">אפשר לנתק בכל רגע במסך "חיבור AI".</p>
    </Shell>
  );
}
