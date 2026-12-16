// @ts-nocheck
import { describe, expect, test } from "bun:test";
import {
  INSTALL_BANNER_DISMISSED_KEY,
  detectInstallPlatform,
  dismissInstallBanner,
  isInstallBannerDismissed,
  isInstalledApp,
  isPhoneUserAgent,
  shouldShowInstallBanner,
} from "./pwa-install";

const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/123.0 Mobile/15E148 Safari/604.1";
const IPAD_DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Mobile Safari/537.36";
const ANDROID_SAMSUNG =
  "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/24.0 Chrome/117.0.0.0 Mobile Safari/537.36";
const ANDROID_FIREFOX = "Mozilla/5.0 (Android 14; Mobile; rv:124.0) Gecko/124.0 Firefox/124.0";
const DESKTOP_CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36";

describe("detectInstallPlatform", () => {
  test("iPhone Safari", () => expect(detectInstallPlatform(IPHONE_SAFARI)).toBe("ios-safari"));
  test("iPhone Chrome is not Safari", () => expect(detectInstallPlatform(IPHONE_CHROME)).toBe("other"));
  test("iPad reporting as a Mac", () => {
    expect(detectInstallPlatform(IPAD_DESKTOP_UA, 5)).toBe("ios-safari");
    expect(detectInstallPlatform(IPAD_DESKTOP_UA, 0)).toBe("other");
  });
  test("Android Chrome", () => expect(detectInstallPlatform(ANDROID_CHROME)).toBe("android-chrome"));
  test("Android Samsung / Firefox are other", () => {
    expect(detectInstallPlatform(ANDROID_SAMSUNG)).toBe("other");
    expect(detectInstallPlatform(ANDROID_FIREFOX)).toBe("other");
  });
  test("desktop and empty", () => {
    expect(detectInstallPlatform(DESKTOP_CHROME)).toBe("other");
    expect(detectInstallPlatform("")).toBe("other");
  });
});

describe("isPhoneUserAgent", () => {
  test("phones", () => {
    expect(isPhoneUserAgent(IPHONE_SAFARI)).toBe(true);
    expect(isPhoneUserAgent(ANDROID_CHROME)).toBe(true);
  });
  test("not phones", () => {
    expect(isPhoneUserAgent(DESKTOP_CHROME)).toBe(false);
    expect(isPhoneUserAgent(IPAD_DESKTOP_UA)).toBe(false);
    expect(isPhoneUserAgent("Mozilla/5.0 (Linux; Android 14; Tablet) Chrome/123.0 Safari/537.36")).toBe(false);
  });
});

describe("isInstalledApp", () => {
  test("either signal", () => {
    expect(isInstalledApp({ displayModeStandalone: true })).toBe(true);
    expect(isInstalledApp({ navigatorStandalone: true })).toBe(true);
    expect(isInstalledApp({})).toBe(false);
    expect(isInstalledApp({ displayModeStandalone: false, navigatorStandalone: false })).toBe(false);
  });
});

describe("shouldShowInstallBanner", () => {
  const base = { platform: "ios-safari", phone: true, installed: false, dismissed: false, canPrompt: false };
  test("iPhone Safari shows", () => expect(shouldShowInstallBanner(base)).toBe(true));
  test("Android needs the prompt", () => {
    expect(shouldShowInstallBanner({ ...base, platform: "android-chrome" })).toBe(false);
    expect(shouldShowInstallBanner({ ...base, platform: "android-chrome", canPrompt: true })).toBe(true);
  });
  test("installed, dismissed, non-phone or other browser: hidden", () => {
    expect(shouldShowInstallBanner({ ...base, installed: true })).toBe(false);
    expect(shouldShowInstallBanner({ ...base, dismissed: true })).toBe(false);
    expect(shouldShowInstallBanner({ ...base, phone: false })).toBe(false);
    expect(shouldShowInstallBanner({ ...base, platform: "other", canPrompt: true })).toBe(false);
  });
});

describe("dismiss flag", () => {
  function memory() {
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) };
  }
  test("remembered once dismissed", () => {
    const s = memory();
    expect(isInstallBannerDismissed(s)).toBe(false);
    dismissInstallBanner(s);
    expect(s.getItem(INSTALL_BANNER_DISMISSED_KEY)).toBe("1");
    expect(isInstallBannerDismissed(s)).toBe(true);
  });
  test("never throws", () => {
    const bad = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); } };
    expect(isInstallBannerDismissed(bad)).toBe(false);
    expect(() => dismissInstallBanner(bad)).not.toThrow();
    expect(isInstallBannerDismissed(null)).toBe(false);
    expect(() => dismissInstallBanner(null)).not.toThrow();
  });
});
