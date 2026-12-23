import { useCallback, useEffect, useRef, useState } from "react";
import { readHeading, stepHeading, type OrientationReading } from "@/lib/heading";

type PermissionedOrientation = { requestPermission?: (absolute?: boolean) => Promise<string> };

/** Motion access was granted on a tap; it lasts until the page reloads. */
let motionGranted = false;

function permissionApi(): PermissionedOrientation | null {
  if (typeof window === "undefined" || typeof DeviceOrientationEvent === "undefined") return null;
  const api = DeviceOrientationEvent as unknown as PermissionedOrientation;
  return typeof api.requestPermission === "function" ? api : null;
}

function screenAngle(): number {
  // iOS before 16.4 has only window.orientation, with the same sign.
  return window.screen?.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0;
}

/**
 * The device's compass direction while `active` and the app is visible. `onHeading` gets smoothed
 * degrees clockwise from north on animation frames (no React render), or null when there is no
 * direction to show: no sensor, no permission, or a reading that is not relative to north.
 */
export function useHeading(active: boolean, onHeading: (deg: number | null) => void) {
  // Listening is always tried: iOS stays silent until access is granted, while Chrome also has
  // requestPermission but may report without it. A grant only starts the listeners over.
  const [grants, setGrants] = useState(0);
  const received = useRef(false);
  const cb = useRef(onHeading);
  useEffect(() => { cb.current = onHeading; });

  useEffect(() => {
    if (!active || typeof window === "undefined") return;
    const jump = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let target: number | null = null;
    let shown: number | null = null;
    let frame = 0;
    let last = 0;

    const draw = (t: number) => {
      frame = 0;
      if (target == null) return;
      shown = shown == null || jump ? target : stepHeading(shown, target, last ? t - last : 16);
      last = t;
      cb.current(shown);
      if (shown !== target) frame = requestAnimationFrame(draw);
      else last = 0;
    };
    const drop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
      target = shown = null;
      cb.current(null);
    };
    const onEvent = (e: Event) => {
      const h = readHeading(e as unknown as OrientationReading, screenAngle());
      if (h == null) return;
      if (h === "lost") {
        if (target != null) drop();
        return;
      }
      received.current = true;
      target = h;
      if (!frame) frame = requestAnimationFrame(draw);
    };

    // Chrome on Android reports north only through the "absolute" event; iOS and others through
    // the plain one. readHeading ignores the relative readings of either.
    const types = ["deviceorientationabsolute", "deviceorientation"];
    const listen = () => {
      types.forEach((type) => window.removeEventListener(type, onEvent));
      if (document.visibilityState === "hidden") drop();
      else types.forEach((type) => window.addEventListener(type, onEvent));
    };
    listen();
    document.addEventListener("visibilitychange", listen);
    return () => {
      document.removeEventListener("visibilitychange", listen);
      types.forEach((type) => window.removeEventListener(type, onEvent));
      drop();
    };
  }, [active, grants]);

  /** Call directly from a tap. Asks only when no direction has arrived and the browser has a way to ask. */
  const askPermission = useCallback(() => {
    const api = permissionApi();
    if (!api || motionGranted || received.current) return;
    try {
      void api.requestPermission!(true).then(
        (answer) => {
          if (answer !== "granted") return;
          motionGranted = true;
          setGrants((n) => n + 1);
        },
        () => {},
      );
    } catch {
      // No motion access: the plain dot stays.
    }
  }, []);

  return { askPermission };
}
