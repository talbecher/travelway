import { useEffect, useState } from "react";
import { Download, Share, X } from "lucide-react";
import {
  detectInstallPlatform,
  dismissInstallBanner,
  isInstallBannerDismissed,
  isInstalledApp,
  isPhoneUserAgent,
  shouldShowInstallBanner,
  type InstallPlatform,
} from "@/lib/pwa-install";

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

// The browser fires `beforeinstallprompt` once, early: keep it at module level so a sheet opened
// later still has it.
let deferredPrompt: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
function notify() {
  listeners.forEach((l) => l());
}
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredPrompt = e as InstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    notify();
  });
}

type InstallInfo = { platform: InstallPlatform; phone: boolean; installed: boolean; canPrompt: boolean };

function readInfo(): InstallInfo {
  const ua = navigator.userAgent;
  let displayModeStandalone = false;
  try {
    displayModeStandalone = window.matchMedia?.("(display-mode: standalone)").matches === true;
  } catch {
    /* ignore */
  }
  return {
    platform: detectInstallPlatform(ua, navigator.maxTouchPoints),
    phone: isPhoneUserAgent(ua),
    installed: isInstalledApp({
      displayModeStandalone,
      navigatorStandalone: (navigator as Navigator & { standalone?: boolean }).standalone,
    }),
    canPrompt: deferredPrompt !== null,
  };
}

/** null until mounted in the browser (server render shows nothing). */
function useInstallInfo(): InstallInfo | null {
  const [info, setInfo] = useState<InstallInfo | null>(null);
  useEffect(() => {
    const update = () => setInfo(readInfo());
    update();
    listeners.add(update);
    return () => void listeners.delete(update);
  }, []);
  return info;
}

async function triggerInstall() {
  const ev = deferredPrompt;
  if (!ev) return;
  try {
    await ev.prompt();
    await ev.userChoice;
  } catch {
    /* user closed the dialog */
  }
  deferredPrompt = null;
  notify();
}

function IosSteps() {
  return (
    <ol className="space-y-1.5 text-sm text-right">
      <li>
        1. לחצו על כפתור השיתוף <Share size={14} className="inline align-text-bottom" aria-label="שיתוף" /> בסרגל של Safari
      </li>
      <li>2. בחרו "הוסף למסך הבית"</li>
      <li>3. לחצו "הוסף"</li>
    </ol>
  );
}

/** Settings row: "התקנת האפליקציה". Hidden when already installed. */
export function InstallAppRow({ className = "" }: { className?: string }) {
  const info = useInstallInfo();
  if (!info || info.installed) return null;
  return (
    <div className={`rounded-lg border border-border p-3 ${className}`}>
      <div className="mb-2 flex items-center gap-1.5 text-sm font-medium">
        <Download size={16} aria-hidden="true" /> התקנת האפליקציה
      </div>
      {info.platform === "ios-safari" ? (
        <IosSteps />
      ) : info.platform === "android-chrome" && info.canPrompt ? (
        <button
          type="button"
          onClick={triggerInstall}
          className="h-11 w-full rounded-lg bg-primary text-sm font-medium text-primary-foreground"
        >
          התקן את האפליקציה
        </button>
      ) : (
        <p className="text-sm text-muted-foreground">
          בדפדפן הזה אין התקנה אוטומטית. בכרום (אנדרואיד) או Safari (אייפון) תופיע האפשרות להתקין.
        </p>
      )}
    </div>
  );
}

/** One small banner on the home screen: phones only, not installed, the X is remembered. */
export function InstallBanner() {
  const info = useInstallInfo();
  const [dismissed, setDismissed] = useState(true);
  useEffect(() => setDismissed(isInstallBannerDismissed()), []);
  if (!info || !shouldShowInstallBanner({ ...info, dismissed })) return null;
  return (
    <div className="mb-3 rounded-xl border border-border bg-card p-3 text-card-foreground">
      <div className="mb-1.5 flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-sm font-medium">
          <Download size={16} aria-hidden="true" /> התקינו את TravelWay על הטלפון
        </span>
        <button
          type="button"
          aria-label="סגירה"
          onClick={() => {
            dismissInstallBanner();
            setDismissed(true);
          }}
          className="flex h-11 w-11 items-center justify-center -m-2"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      {info.platform === "ios-safari" ? (
        <IosSteps />
      ) : (
        <button
          type="button"
          onClick={triggerInstall}
          className="h-11 w-full rounded-lg bg-primary text-sm font-medium text-primary-foreground"
        >
          התקן את האפליקציה
        </button>
      )}
    </div>
  );
}
