/**
 * Single, guarded service-worker registration point.
 * Never registers in dev, iframes, Lovable preview hosts, or with ?sw=off —
 * in those contexts it actively unregisters any stale /sw.js registration.
 */
const SW_PATH = "/sw.js";

function isBlockedContext(): boolean {
  if (!import.meta.env.PROD) return true;
  try {
    if (window.top !== window.self) return true;
  } catch {
    return true;
  }
  const host = window.location.hostname;
  if (host.startsWith("id-preview--") || host.startsWith("preview--")) return true;
  if (host === "lovableproject.com" || host.endsWith(".lovableproject.com")) return true;
  if (host === "lovableproject-dev.com" || host.endsWith(".lovableproject-dev.com")) return true;
  if (host === "beta.lovable.dev" || host.endsWith(".beta.lovable.dev")) return true;
  if (new URLSearchParams(window.location.search).has("sw")) {
    if (new URLSearchParams(window.location.search).get("sw") === "off") return true;
  }
  return false;
}

async function unregisterAppSw() {
  if (!("serviceWorker" in navigator)) return;
  const regs = await navigator.serviceWorker.getRegistrations();
  await Promise.allSettled(
    regs
      .filter((r) => (r.active?.scriptURL ?? r.installing?.scriptURL ?? "").endsWith(SW_PATH))
      .map((r) => r.unregister()),
  );
}

/** The old runtime image cache also held Google Places photos for 30 days; drop it everywhere. */
function deleteLegacyImageCache() {
  if (typeof caches === "undefined") return;
  void caches.delete("tw-images").catch(() => {
    /* best-effort */
  });
}

export function registerServiceWorker() {
  if (typeof window === "undefined") return;
  deleteLegacyImageCache();
  if (!("serviceWorker" in navigator)) return;
  if (isBlockedContext()) {
    void unregisterAppSw();
    return;
  }
  void navigator.serviceWorker.register(SW_PATH, { scope: "/" }).catch(() => {
    /* offline support is best-effort */
  });
}
