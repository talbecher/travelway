/**
 * True only when the browser reports geolocation permission as already "granted". Never asks for
 * permission. Any missing/partial Permissions API (older iOS Safari), a rejected query or a throw
 * → false, so callers keep the tap-only flow.
 */
export async function geolocationAlreadyGranted(
  nav: Pick<Navigator, "permissions" | "geolocation"> | undefined = typeof navigator === "undefined" ? undefined : navigator,
): Promise<boolean> {
  try {
    if (!nav?.geolocation || typeof nav.permissions?.query !== "function") return false;
    const status = await nav.permissions.query({ name: "geolocation" as PermissionName });
    return status?.state === "granted";
  } catch {
    return false;
  }
}

/**
 * Shows "my location" without prompting: when permission is already granted, reads one position
 * and passes it to `onPos` (no map movement here). Returns a cancel function for effect cleanup.
 */
export function autoLocateIfGranted(onPos: (pos: { lat: number; lng: number }) => void): () => void {
  let cancelled = false;
  void geolocationAlreadyGranted().then((ok) => {
    if (!ok || cancelled) return;
    try {
      navigator.geolocation.getCurrentPosition(
        (p) => { if (!cancelled) onPos({ lat: p.coords.latitude, lng: p.coords.longitude }); },
        () => {},
        { timeout: 8000, maximumAge: 60_000 },
      );
    } catch {
      // Partial geolocation implementations: stay on the tap-only flow.
    }
  });
  return () => { cancelled = true; };
}
