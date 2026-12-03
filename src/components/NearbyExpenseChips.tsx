import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { RefreshCw } from "lucide-react";
import type { LatLng } from "@/lib/coords";
import { geolocationAlreadyGranted } from "@/lib/geo-permission";
import { geoFailureKind } from "@/lib/geo";
import { searchNearbyPlaces } from "@/lib/places.functions";
import {
  buildNearbyChips,
  nearbyDistanceLabel,
  readNearbyCache,
  writeNearbyCache,
  type NearbyCache,
  type NearbyChip,
  type NearbyGooglePlace,
  type NearbySavedRec,
} from "@/lib/nearby-expense";

/** In-memory only (per page load): rounded position → Google places, 10 minutes. */
const nearbyCache: NearbyCache = new Map();

export type NearbyPick = NearbyChip | { kind: "here"; key: "here"; point: LatLng };

type GeoState = "checking" | "ask" | "locating" | "ready" | "denied";

/**
 * "לידך עכשיו": saved recs near the user (⭐), Google places nearby and the current position.
 * Reads the position on open only when permission is already granted; otherwise one chip asks.
 * Google is called once per opening (or on "רענן"), never offline; failures show no error.
 */
export function NearbyExpenseChips({
  recs,
  selectedKey,
  onPick,
}: {
  recs: NearbySavedRec[];
  selectedKey: string | null;
  onPick: (pick: NearbyPick) => void;
}) {
  const nearby = useServerFn(searchNearbyPlaces);
  const [geo, setGeo] = useState<GeoState>("checking");
  const [pos, setPos] = useState<LatLng | null>(null);
  const [google, setGoogle] = useState<NearbyGooglePlace[]>([]);
  const alive = useRef(true);
  const inFlight = useRef(false);

  const loadGoogle = useCallback(async (p: LatLng, force: boolean) => {
    if (!force) {
      const cached = readNearbyCache(nearbyCache, p, Date.now());
      if (cached) { setGoogle(cached); return; }
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const r = await nearby({ data: { lat: p.lat, lng: p.lng } });
      if (!r.error) writeNearbyCache(nearbyCache, p, r.places, Date.now());
      if (alive.current && !r.error) setGoogle(r.places);
    } catch {
      // Offline / server error: keep saved recs and "current location" only, no message.
    } finally {
      inFlight.current = false;
    }
  }, [nearby]);

  const locate = useCallback((force: boolean) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) { setGeo("ask"); return; }
    setGeo("locating");
    try {
      navigator.geolocation.getCurrentPosition(
        (g) => {
          if (!alive.current) return;
          const p = { lat: g.coords.latitude, lng: g.coords.longitude };
          setPos(p);
          setGeo("ready");
          void loadGoogle(p, force);
        },
        (err) => { if (alive.current) setGeo(geoFailureKind(err) === "denied" ? "denied" : "ask"); },
        { timeout: 10_000, maximumAge: 60_000, enableHighAccuracy: true },
      );
    } catch {
      setGeo("ask");
    }
  }, [loadGoogle]);

  // Once per opening (the form remounts per opening).
  const locateRef = useRef(locate);
  locateRef.current = locate;
  useEffect(() => {
    alive.current = true;
    void geolocationAlreadyGranted().then((ok) => {
      if (!alive.current) return;
      if (ok) locateRef.current(false);
      else setGeo("ask");
    });
    return () => { alive.current = false; };
  }, []);

  const chips = useMemo(
    () => (pos ? buildNearbyChips({ user: pos, recs, google }) : []),
    [pos, recs, google],
  );

  const chipBase =
    "flex min-h-11 max-w-[13rem] shrink-0 flex-col items-start justify-center rounded-full border px-3 py-1 text-start text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const chipTone = (key: string) =>
    selectedKey === key
      ? "border-primary bg-primary/10 text-foreground"
      : "border-border bg-background text-foreground";

  return (
    <div className="space-y-1 px-3 py-2" data-testid="nearby-expense">
      <div className="mr-8 flex min-h-6 items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">לידך עכשיו</span>
        {geo === "ready" && (
          <button
            type="button"
            onClick={() => locate(true)}
            className="-my-2 flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full px-2 text-xs text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="רענן מקומות לידך"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            רענן
          </button>
        )}
      </div>
      <div className="mr-8 -mb-1 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label="מקומות לידך">
        {geo === "checking" || geo === "locating" ? (
          <span className="flex min-h-11 items-center text-xs text-muted-foreground">מאתר מיקום…</span>
        ) : geo === "ask" ? (
          <button type="button" onClick={() => locate(false)} className={`${chipBase} ${chipTone("ask")}`}>
            📍 הצע לפי המיקום שלי
          </button>
        ) : geo === "denied" ? (
          <span className="flex min-h-11 items-center text-xs text-muted-foreground">אין הרשאת מיקום</span>
        ) : (
          <>
            {chips.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => onPick(c)}
                aria-pressed={selectedKey === c.key}
                className={`${chipBase} ${chipTone(c.key)}`}
              >
                <span className="max-w-full truncate font-medium">
                  {c.kind === "saved" ? "⭐ " : ""}
                  {c.name}
                </span>
                <span className="max-w-full truncate text-[11px] text-muted-foreground">
                  {c.kind === "google" && c.typeLabel ? `${c.typeLabel} · ` : ""}
                  {nearbyDistanceLabel(c.distanceM)}
                </span>
              </button>
            ))}
            {pos && (
              <button
                type="button"
                onClick={() => onPick({ kind: "here", key: "here", point: pos })}
                aria-pressed={selectedKey === "here"}
                className={`${chipBase} ${chipTone("here")}`}
              >
                <span className="font-medium">📍 המיקום הנוכחי</span>
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
