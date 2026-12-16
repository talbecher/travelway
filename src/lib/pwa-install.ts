/**
 * Install-the-app guidance: which platform we are on, whether the app is already installed, and
 * whether the home-screen banner should show. Pure rules first, then a tiny storage wrapper for the
 * "closed the banner" flag that never throws.
 */
export type InstallPlatform = "ios-safari" | "android-chrome" | "other";

export const INSTALL_BANNER_DISMISSED_KEY = "tw.installBannerDismissed.v1";

export function detectInstallPlatform(userAgent: string, maxTouchPoints = 0): InstallPlatform {
  const ua = userAgent || "";
  // iPadOS 13+ reports itself as a Mac with touch points.
  const ios = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && maxTouchPoints > 1);
  if (ios) {
    const otherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|GSA\//.test(ua);
    return !otherBrowser && /Safari\//.test(ua) ? "ios-safari" : "other";
  }
  if (/Android/.test(ua)) {
    const notChrome = /EdgA|OPR\/|SamsungBrowser|Firefox|UCBrowser|MiuiBrowser/.test(ua);
    return !notChrome && /Chrome\//.test(ua) ? "android-chrome" : "other";
  }
  return "other";
}

/** A phone (not a tablet or desktop): iPhone/iPod, or Android with the "Mobile" token. */
export function isPhoneUserAgent(userAgent: string): boolean {
  const ua = userAgent || "";
  return /iPhone|iPod/.test(ua) || (/Android/.test(ua) && /Mobile/.test(ua));
}

export function isInstalledApp(signals: { displayModeStandalone?: boolean; navigatorStandalone?: boolean }): boolean {
  return signals.displayModeStandalone === true || signals.navigatorStandalone === true;
}

export function shouldShowInstallBanner(input: {
  platform: InstallPlatform;
  phone: boolean;
  installed: boolean;
  dismissed: boolean;
  /** Android: the browser handed us a `beforeinstallprompt` we can trigger. */
  canPrompt: boolean;
}): boolean {
  if (input.installed || input.dismissed || !input.phone) return false;
  if (input.platform === "ios-safari") return true;
  if (input.platform === "android-chrome") return input.canPrompt;
  return false;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function isInstallBannerDismissed(storage: StorageLike | null = defaultStorage()): boolean {
  try {
    return storage?.getItem(INSTALL_BANNER_DISMISSED_KEY) === "1";
  } catch {
    return false;
  }
}

export function dismissInstallBanner(storage: StorageLike | null = defaultStorage()): void {
  try {
    storage?.setItem(INSTALL_BANNER_DISMISSED_KEY, "1");
  } catch {
    /* storage unavailable: the banner may come back next visit */
  }
}
