import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { parseLatLngFromMapsUrl } from "./coords";

const MAX_HOPS = 5;

/** Hosts a Google Maps short link may lead to: the goo.gl short hosts and Google (Maps) domains. */
function isGoogleMapsHost(host: string): boolean {
  const h = host.toLowerCase();
  return (
    h === "maps.app.goo.gl" ||
    h === "goo.gl" ||
    h.endsWith(".app.goo.gl") ||
    h === "consent.google.com" ||
    /^(www\.|maps\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})$/.test(h)
  );
}

/**
 * Resolves a short Google Maps share URL (maps.app.goo.gl / goo.gl/maps) by
 * following redirects server-side and extracting lat/lng from the final URL.
 * Fails silently on timeout / network error — returns null so the form can
 * still save with null coordinates.
 */
export const resolveMapsUrl = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { url: string }) => {
    if (!input || typeof input.url !== "string") throw new Error("url required");
    return { url: input.url.slice(0, 2048) };
  })
  .handler(async ({ data }): Promise<{ lat: number; lng: number; resolvedUrl: string } | null> => {
    const url = data.url.trim();
    if (!url) return null;

    // Only resolve known short-link hosts; anything else, the client regex already tried.
    let host = "";
    try {
      host = new URL(url).hostname.toLowerCase();
    } catch {
      return null;
    }
    const isShort =
      host === "maps.app.goo.gl" ||
      host === "goo.gl" ||
      host.endsWith(".app.goo.gl");
    if (!isShort) {
      const direct = parseLatLngFromMapsUrl(url);
      return direct ? { ...direct, resolvedUrl: url } : null;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
      // Redirects are followed by hand so that only Google Maps hosts are ever requested;
      // a hop to any other host (or to plain http) ends with null.
      let current = url;
      for (let hop = 0; hop < MAX_HOPS; hop++) {
        const res = await fetch(current, {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
          headers: { "User-Agent": "Mozilla/5.0" },
        });
        void res.body?.cancel().catch(() => {});
        const location = res.status >= 300 && res.status < 400 ? res.headers.get("location") : null;
        if (!location) break;
        let next: URL;
        try {
          next = new URL(location, current);
        } catch {
          clearTimeout(timeout);
          return null;
        }
        if (next.protocol !== "https:" || !isGoogleMapsHost(next.hostname)) {
          clearTimeout(timeout);
          return null;
        }
        current = next.toString();
      }
      clearTimeout(timeout);

      const finalUrl = current;
      const coords = parseLatLngFromMapsUrl(finalUrl);
      return coords ? { ...coords, resolvedUrl: finalUrl } : null;
    } catch {
      clearTimeout(timeout);
      return null;
    }
  });
