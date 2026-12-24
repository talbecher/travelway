import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import type { LatLng } from "@/lib/coords";
import { geoFailureKind } from "@/lib/geo";
import { geolocationAlreadyGranted } from "@/lib/geo-permission";
import { isQuotaExceeded } from "@/lib/google-quota";
import { readNearbyCache, writeNearbyCache, type NearbyCache, type NearbyGooglePlace } from "@/lib/nearby-expense";
import { searchNearbyPlaces } from "@/lib/places.functions";

/** In-memory only (per page load): rounded position → Google places, 10 minutes. Shared by every caller. */
const nearbyCache: NearbyCache = new Map();

export type NearbyGeoState = "checking" | "ask" | "locating" | "ready" | "denied";
export type NearbyGoogleState = "idle" | "loading" | "ready" | "error" | "quota";

/**
 * The user's position and the Google places around it. The position is read on mount only when
 * permission is already granted; otherwise `locate` (a tap) asks.
 * `autoGoogle`: Google is called once the position is known (quick expense). Without it Google is
 * called only by `findGoogle`. Never offline.
 */
export function useNearbyPlaces({ autoGoogle }: { autoGoogle: boolean }) {
  const nearby = useServerFn(searchNearbyPlaces);
  const [geo, setGeo] = useState<NearbyGeoState>("checking");
  const [pos, setPos] = useState<LatLng | null>(null);
  const [google, setGoogle] = useState<NearbyGooglePlace[]>([]);
  const [googleState, setGoogleState] = useState<NearbyGoogleState>("idle");
  const alive = useRef(true);
  const inFlight = useRef(false);

  const loadGoogle = useCallback(async (p: LatLng, force: boolean) => {
    if (!force) {
      const cached = readNearbyCache(nearbyCache, p, Date.now());
      if (cached) { setGoogle(cached); setGoogleState("ready"); return; }
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) { setGoogleState("error"); return; }
    if (inFlight.current) return;
    inFlight.current = true;
    setGoogleState("loading");
    let state: NearbyGoogleState = "error";
    try {
      const r = await nearby({ data: { lat: p.lat, lng: p.lng } });
      if (!r.error) {
        writeNearbyCache(nearbyCache, p, r.places, Date.now());
        if (alive.current) setGoogle(r.places);
        state = "ready";
      } else if (isQuotaExceeded(r)) state = "quota";
    } catch {
      // Offline / server error: reported as "error"; saved places still work.
    } finally {
      inFlight.current = false;
      if (alive.current) setGoogleState(state);
    }
  }, [nearby]);

  const locate = useCallback((force = false) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) { setGeo("ask"); return; }
    setGeo("locating");
    try {
      navigator.geolocation.getCurrentPosition(
        (g) => {
          if (!alive.current) return;
          const p = { lat: g.coords.latitude, lng: g.coords.longitude };
          setPos(p);
          setGeo("ready");
          if (autoGoogle) void loadGoogle(p, force);
        },
        (err) => { if (alive.current) setGeo(geoFailureKind(err) === "denied" ? "denied" : "ask"); },
        { timeout: 10_000, maximumAge: 60_000, enableHighAccuracy: true },
      );
    } catch {
      setGeo("ask");
    }
  }, [autoGoogle, loadGoogle]);

  /** Google places around the known position (a tap); a recent answer is reused. */
  const findGoogle = useCallback(() => { if (pos) void loadGoogle(pos, false); }, [pos, loadGoogle]);

  // Once per opening (callers mount it per opening).
  const locateRef = useRef(locate);
  useEffect(() => { locateRef.current = locate; });
  useEffect(() => {
    alive.current = true;
    void geolocationAlreadyGranted().then((ok) => {
      if (!alive.current) return;
      if (ok) locateRef.current(false);
      else setGeo("ask");
    });
    return () => { alive.current = false; };
  }, []);

  return { geo, pos, google, googleState, locate, findGoogle };
}
