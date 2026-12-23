import { useCallback, useEffect, useRef, useState } from "react";
import { geoFailureKind, type GeoFailure } from "@/lib/geo";
import { geolocationAlreadyGranted } from "@/lib/geo-permission";

export type LivePosition = { lat: number; lng: number; accuracy: number | null };

const WATCH_OPTIONS: PositionOptions = { enableHighAccuracy: true, timeout: 10_000, maximumAge: 10_000 };

type WatchGeo = Pick<Geolocation, "watchPosition" | "clearWatch">;

/**
 * One position watch that runs only while it is wanted (`start`) and the app is visible: hiding
 * the app clears it, showing it again resumes it. A denied permission ends it until the next
 * `start`; "no position right now" keeps it running, so a later fix still arrives. Nothing is
 * reported after `stop`, nor from a watch that was already cleared.
 */
export function createLiveWatch({
  geo,
  visible,
  onPosition,
  onFailure,
}: {
  geo: WatchGeo;
  visible: () => boolean;
  onPosition: (pos: LivePosition) => void;
  onFailure: (kind: GeoFailure) => void;
}) {
  let wanted = false;
  let run: { id: number | null } | null = null;

  const clear = () => {
    const cur = run;
    run = null;
    if (cur?.id != null) geo.clearWatch(cur.id);
  };
  const sync = () => {
    if (!wanted || !visible()) return clear();
    if (run) return;
    const mine: { id: number | null } = { id: null };
    run = mine;
    const fail = (err?: { code?: number }) => {
      if (run !== mine) return;
      const kind = geoFailureKind(err);
      if (kind === "denied") {
        wanted = false;
        clear();
      }
      onFailure(kind);
    };
    try {
      const id = geo.watchPosition(
        (p) => {
          if (run !== mine) return;
          const { latitude, longitude, accuracy } = p.coords;
          onPosition({ lat: latitude, lng: longitude, accuracy: Number.isFinite(accuracy) ? accuracy : null });
        },
        fail,
        WATCH_OPTIONS,
      );
      mine.id = id;
      // Answered synchronously and already ended: the id was not known to `clear` yet.
      if (run !== mine) geo.clearWatch(id);
    } catch {
      fail();
      if (run === mine) run = null;
    }
  };
  return {
    start: () => {
      wanted = true;
      sync();
    },
    stop: () => {
      wanted = false;
      clear();
    },
    /** Call when the app's visibility changes. */
    sync,
  };
}

/**
 * The device's position while the calling map is mounted and the app is visible. Never prompts by
 * itself: it starts alone only when permission was already granted, otherwise on `request` (a tap).
 * `onFailure` is called for a tap that found no position, and when permission is taken away.
 */
export function useLivePosition(onFailure: (kind: GeoFailure) => void) {
  const [pos, setPos] = useState<LivePosition | null>(null);
  /** The shown position is the last known one: the device cannot find a newer one right now. */
  const [stale, setStale] = useState(false);
  const posRef = useRef<LivePosition | null>(null);
  const asked = useRef(false);
  const failureRef = useRef(onFailure);
  useEffect(() => { failureRef.current = onFailure; });
  const watchRef = useRef<ReturnType<typeof createLiveWatch> | null>(null);

  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.geolocation) return;
    const show = (next: LivePosition | null) => {
      posRef.current = next;
      setPos(next);
    };
    const watch = createLiveWatch({
      geo: navigator.geolocation,
      visible: () => document.visibilityState !== "hidden",
      onPosition: (next) => {
        asked.current = false;
        setStale(false);
        show(next);
      },
      onFailure: (kind) => {
        const report = asked.current || (kind === "denied" && posRef.current != null);
        asked.current = false;
        if (kind === "denied") show(null);
        else setStale(true);
        if (report) failureRef.current(kind);
      },
    });
    watchRef.current = watch;
    document.addEventListener("visibilitychange", watch.sync);
    let cancelled = false;
    void geolocationAlreadyGranted().then((ok) => {
      if (ok && !cancelled) watch.start();
    });
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", watch.sync);
      watch.stop();
      watchRef.current = null;
    };
  }, []);

  const request = useCallback(() => {
    if (!watchRef.current) {
      failureRef.current("unavailable");
      return;
    }
    if (!posRef.current) {
      // Start over, so this tap gets its own answer.
      asked.current = true;
      watchRef.current.stop();
    }
    watchRef.current.start();
  }, []);

  return { pos, stale, request };
}
