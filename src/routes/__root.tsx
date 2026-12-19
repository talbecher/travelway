import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, lazy, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { AuthGate } from "@/components/AuthGate";
import { BottomNav } from "@/components/BottomNav";
import { GlobalFab } from "@/components/GlobalFab";
import { ConverterPill } from "@/components/ConverterPill";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Link } from "@tanstack/react-router";
import { Settings, LogOut, Share2, ArrowLeftRight, Search } from "lucide-react";
import { GlobalSearch } from "@/components/GlobalSearch";

import { Toaster, toast } from "sonner";
import { useTrip } from "@/hooks/use-trip";
import { signOut, useAuth } from "@/hooks/use-auth";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useState } from "react";
import { BottomSheet } from "@/components/BottomSheet";
import { TripPicker } from "@/components/TripPicker";
import { useTripsList } from "@/hooks/use-trips-list";
import { getActiveTripId } from "@/lib/constants";
import { OfflineBanner } from "@/components/OfflineBanner";
import { registerServiceWorker } from "@/lib/register-sw";
import { startOfflinePersistence } from "@/lib/offline-persist";
import { isGateExemptPath } from "@/lib/legal";
import { readPendingJoin } from "@/lib/pending-join";
import { readPendingOAuth } from "@/lib/pending-oauth";
import { LegalLinks } from "@/components/LegalLinks";
import { FeedbackLink } from "@/components/FeedbackLink";
import { InstallAppRow, InstallBanner } from "@/components/InstallApp";

const THEME_INIT = `(function(){try{var t=localStorage.getItem('theme');if(!t){localStorage.setItem('theme','light');t='light';}if(t==='dark')document.documentElement.classList.add('dark');}catch(e){}})();`;

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen min-h-dvh items-center justify-center bg-background px-6" dir="rtl">
      <div className="max-w-sm text-center space-y-3">
        <h1 className="text-5xl font-medium">404</h1>
        <p className="text-muted-foreground">הדף לא נמצא.</p>
        <a href="/" className="inline-block px-4 py-2 rounded-lg bg-[color:var(--terracotta)] text-white text-sm">
          חזרה הביתה
        </a>
      </div>
    </div>
  );
}

function ErrorComponentBase({ error, reset }: { error: unknown; reset: () => void }) {
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "root" });
  }, [error]);
  return (
    <div className="flex min-h-screen min-h-dvh items-center justify-center bg-background px-6" dir="rtl">
      <div className="max-w-sm text-center space-y-3">
        <h1 className="text-xl font-medium">משהו השתבש</h1>
        <p className="text-sm text-muted-foreground">נסה שוב או חזור לדף הבית.</p>
        <div className="flex gap-2 justify-center">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="px-4 py-2 rounded-lg bg-[color:var(--terracotta)] text-white text-sm"
          >
            נסה שוב
          </button>
          <a href="/" className="px-4 py-2 rounded-lg border border-border text-sm">
            דף הבית
          </a>
        </div>
      </div>
    </div>
  );
}

const ErrorComponentLazy = lazy(async () => ({ default: ErrorComponentBase }));

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "TravelWay" },
      { name: "description", content: "TravelWay — your all-in-one travel planner" },
      { name: "theme-color", content: "#FAF7F2", media: "(prefers-color-scheme: light)" },
      { name: "theme-color", content: "#191713", media: "(prefers-color-scheme: dark)" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "TravelWay" },
      { property: "og:title", content: "TravelWay" },
      { property: "og:description", content: "TravelWay — your all-in-one travel planner" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "TravelWay" },
      { name: "twitter:description", content: "TravelWay — your all-in-one travel planner" },
      {
        property: "og:image",
        content:
          "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/e40f87d4-81b7-49ec-ae27-f94fd610d900/id-preview-37c53afa--779c2280-6d33-4962-bbc5-72ed8503f7b4.lovable.app-1783622674887.png",
      },
      {
        name: "twitter:image",
        content:
          "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev/e40f87d4-81b7-49ec-ae27-f94fd610d900/id-preview-37c53afa--779c2280-6d33-4962-bbc5-72ed8503f7b4.lovable.app-1783622674887.png",
      },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "icon", type: "image/png", href: "/favicon.png" },
      { rel: "apple-touch-icon", href: "/icon-192.png" },
      { rel: "preconnect", href: "https://rsms.me/" },
      { rel: "stylesheet", href: "https://rsms.me/inter/inter.css" },
      { rel: "stylesheet", href: "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponentLazy,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <head>
        <HeadContent />
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT }} />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  // /privacy, /terms and /join/<token> render without AuthGate and the app shell
  // (the legal pages open signed out; JoinRoute does its own sign-in and join).
  const publicLegal = useRouterState({ select: (s) => isGateExemptPath(s.location.pathname) });

  useEffect(() => {
    registerServiceWorker();
    void startOfflinePersistence(queryClient);
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthListener />
      <PendingJoinRedirect />
      <OfflineBanner />
      {publicLegal ? (
        <Outlet />
      ) : (
        <AuthGate>
          <AppShell />
        </AuthGate>
      )}
      <Toaster position="top-center" richColors={false} />
    </QueryClientProvider>
  );
}

function AppShell() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const isEditFlag = useRouterState({
    select: (s) => (s.location.search as Record<string, unknown>).edit === true,
  });
  const isOnboarding = pathname === "/onboarding";
  const { user } = useAuth();
  const { data: tripsForSwitcher = [] } = useTripsList(user?.id);
  // Single source: the trip switcher (with sign-out inside) shows iff this is true;
  // otherwise the header keeps its sign-out button, so sign-out is never hidden.
  const showTripSwitcher = !isOnboarding && tripsForSwitcher.length >= 1;
  // Create mode only (edit !== true): hide bottom nav. Edit mode shell unchanged.
  const isCreating = isOnboarding && !isEditFlag;
  const [searchOpen, setSearchOpen] = useState(false);
  return (
    <div className="min-h-screen min-h-dvh bg-background text-foreground">
      <header
        className="sticky top-0 z-30 pt-[env(safe-area-inset-top)] border-b border-border bg-background backdrop-blur-xl"
        style={{ background: "color-mix(in oklab, var(--background) 92%, transparent)" }}
      >
        <div className="mx-auto flex min-h-[52px] max-w-md items-center justify-between gap-1 px-3 py-1">
          <div className="flex min-w-0 items-center gap-1">
            {showTripSwitcher && <SwitchTripButton />}
            {!isOnboarding && (
              <button
                onClick={() => setSearchOpen(true)}
                aria-label="חיפוש"
                className="flex h-11 w-11 min-w-11 items-center justify-center rounded-full border border-border text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Search size={20} />
              </button>
            )}
          </div>
          <div className="flex min-w-0 items-center gap-1">
            {!isOnboarding && <ConverterPill />}
            {!isOnboarding && <TripSettingsLink />}
            {!showTripSwitcher && <SignOutButton />}
          </div>
        </div>
      </header>
      <GlobalSearch open={searchOpen} onOpenChange={setSearchOpen} />

      <main className="max-w-md mx-auto px-4 pb-[calc(74px+env(safe-area-inset-bottom))]">
        {pathname === "/" && <InstallBanner />}
        <Outlet />
      </main>
      {!isOnboarding && <GlobalFab />}
      {!isCreating && <BottomNav />}
    </div>
  );
}

function HeaderTitle() {
  const { data: trip } = useTrip();
  return <div className="text-xs text-muted-foreground truncate max-w-[60vw]">{trip?.title ?? "מתכנן טיולים"}</div>;
}

function TripSettingsLink() {
  const { data: trip } = useTrip();
  if (!trip) return null;
  return (
    <Link
      to="/onboarding"
      search={{ edit: true }}
      aria-label="עריכת פרטי הטיול"
      className="flex h-11 w-11 min-w-11 items-center justify-center rounded-full border border-border text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Settings size={20} />
    </Link>
  );
}

/**
 * Google sign-in returns to "/", not to the invitation link: when a link was opened signed out,
 * its token was saved, so a signed-in user outside the exempt pages continues to /join/<token>.
 */
function PendingJoinRedirect() {
  const { user } = useAuth();
  const router = useRouter();
  const exempt = useRouterState({ select: (s) => isGateExemptPath(s.location.pathname) });
  useEffect(() => {
    if (!user || exempt) return;
    // An AI connector's consent page opened signed out comes first: the AI client is waiting.
    const consent = readPendingOAuth();
    if (consent) {
      window.location.assign(consent);
      return;
    }
    const token = readPendingJoin();
    if (token) void router.navigate({ to: "/join/$token", params: { token } });
  }, [user, exempt, router]);
  return null;
}

function AuthListener() {
  const qc = useQueryClient();
  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        // Wipe cache so the next user cannot see previous user's data.
        qc.clear();
      } else if (event === "SIGNED_IN" || event === "USER_UPDATED") {
        qc.invalidateQueries();
      }
    });
    return () => sub.subscription.unsubscribe();
  }, [qc]);
  return null;
}

function useSignOutHandler() {
  const qc = useQueryClient();
  return async function handleClick() {
    await qc.cancelQueries();
    qc.clear();
    await signOut();
    window.location.href = "/";
  };
}

function SignOutButton() {
  const handleClick = useSignOutHandler();
  return (
    <button
      onClick={handleClick}
      aria-label="התנתקות"
      className="flex h-11 w-11 min-w-11 items-center justify-center rounded-full border border-border text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <LogOut size={20} />
    </button>
  );
}

function ShareTripButton() {
  const { data: trip } = useTrip();
  if (!trip?.share_token) return null;
  async function handleClick() {
    const url = `${window.location.origin}/join/${trip!.share_token}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success("קישור השיתוף הועתק");
    } catch {
      toast.message(url);
    }
  }
  return (
    <button
      onClick={handleClick}
      aria-label="שתף טיול"
      className="flex h-11 w-11 min-w-11 items-center justify-center rounded-full border border-border text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Share2 size={20} />
    </button>
  );
}

function SwitchTripButton() {
  const { user } = useAuth();
  const { data: trips = [] } = useTripsList(user?.id);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const handleSignOut = useSignOutHandler();
  if (trips.length < 1) return null;
  const activeId = getActiveTripId();
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        aria-label="הטיולים שלי"
        className="flex h-11 w-11 min-w-11 items-center justify-center rounded-full border border-border text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeftRight size={20} />
      </button>
      <BottomSheet open={open} onOpenChange={setOpen} title="הטיולים שלי">
        <TripPicker
          userId={user?.id}
          activeTripId={activeId}
          onPick={() => setOpen(false)}
          onCreateNew={() => {
            setOpen(false);
            router.navigate({ to: "/onboarding", search: {} });
          }}
          onDeleted={(nextId) => {
            setOpen(false);
            if (!nextId) router.navigate({ to: "/onboarding" });
            else router.navigate({ to: "/" });
          }}
        />
        <Link
          to="/ai-access"
          onClick={() => setOpen(false)}
          className="mt-3 flex h-11 items-center justify-center rounded-lg border border-border text-sm text-muted-foreground"
        >
          גישת AI לקריאת הטיול
        </Link>
        <InstallAppRow className="mt-3" />
        <LegalLinks className="mt-3 block text-center text-xs text-muted-foreground" />
        <div className="text-center text-muted-foreground"><FeedbackLink /></div>
        <div className="mt-3 border-t border-border pt-2">
          <button
            type="button"
            onClick={handleSignOut}
            className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-sm font-medium text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <LogOut size={18} />
            <span>התנתקות</span>
          </button>
        </div>
      </BottomSheet>
    </>
  );
}
