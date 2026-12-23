import { useEffect, useMemo, useRef, useState } from "react";
import { Circle, Marker, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import { Locate, LocateFixed } from "lucide-react";
import { useLivePosition } from "@/hooks/use-live-position";
import type { GeoFailure } from "@/lib/geo";

/**
 * "My location" pieces shared by the Leaflet maps (RecsMap, DayMap, StopFocusMap). Imports Leaflet, so it
 * must only be imported from modules that are themselves loaded dynamically behind ClientOnly.
 */

export type UserPos = { lat: number; lng: number };

/** `stale`: grey, for a last known position the device cannot refresh right now. */
export function userLocationIcon(stale = false): L.DivIcon {
  const [color, halo] = stale ? ["#8A9099", "rgba(138,144,153,0.3)"] : ["#4A90E2", "rgba(74,144,226,0.3)"];
  return L.divIcon({
    className: "",
    html: `<div data-user-dot="${stale ? "stale" : "live"}" style="width:16px;height:16px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 0 0 4px ${halo};"></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });
}

export function radiusBounds(user: UserPos, radiusM: number) {
  return L.latLng(user.lat, user.lng).toBounds(radiusM * 2);
}

export function LocateButton({
  userPos,
  onNoGeo,
  radiusM,
  bottom = 16,
  size = 40,
  following,
  onPress,
}: {
  userPos: UserPos | null;
  onNoGeo: () => void;
  radiusM?: number;
  bottom?: number;
  /** Button diameter in px (default 40, unchanged for existing maps). */
  size?: number;
  /** Live maps only: the map is following the user (filled button). */
  following?: boolean;
  /** Live maps only: replaces the default "center once". */
  onPress?: () => void;
}) {
  const map = useMap();
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (onPress) { onPress(); return; }
        if (!userPos) { onNoGeo(); return; }
        if (radiusM) map.fitBounds(radiusBounds(userPos, radiusM), { padding: [24, 24], animate: true });
        else map.setView([userPos.lat, userPos.lng], 15, { animate: true });
      }}
      aria-label={radiusM ? "למיקום שלי" : "התמקד עלי"}
      aria-pressed={following}
      style={{
        position: "absolute", bottom, right: 12, zIndex: 500,
        width: size, height: size, borderRadius: 999,
        background: following ? "#4A90E2" : "#fff", border: "1px solid rgba(0,0,0,0.15)",
        boxShadow: "0 2px 8px rgba(0,0,0,0.25)",
        display: "flex", alignItems: "center", justifyContent: "center",
        cursor: "pointer",
        color: following ? "#fff" : userPos ? "#4A90E2" : "#9ca3af",
      }}
    >
      {following ? <LocateFixed size={18} /> : <Locate size={18} />}
    </button>
  );
}

const STOP_FOLLOW = "stopfollow";

/** Call before moving the map for another reason (a selected stop, the whole route), so following does not pull it back. */
export function stopFollowingUser(map: L.Map) {
  map.fire(STOP_FOLLOW);
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/**
 * The user's live position (dot and accuracy circle) and the locate button. A tap centers on the
 * user and follows them until the map is dragged or moves for another reason; the opening frame
 * is never changed. The position is read only while the map is mounted and the app is visible.
 */
export function LiveUserLocation({
  bottom,
  size,
  coveredBottom = 0,
  onGeoError,
}: {
  bottom: number;
  size?: number;
  /** Height of the map covered from below (bar / card): the user is centered in what is left. */
  coveredBottom?: number;
  onGeoError: (kind: GeoFailure) => void;
}) {
  const map = useMap();
  const [following, setFollowing] = useState(false);
  const { pos, stale, request } = useLivePosition((kind) => {
    setFollowing(false);
    onGeoError(kind);
  });
  /** The next centering is the tap's own: come close enough to see the street. */
  const zoomIn = useRef(false);
  const zooming = useRef(false);
  const [zoomTick, setZoomTick] = useState(0);

  useMapEvents({
    dragstart: () => setFollowing(false),
    keydown: (e) => { if (e.originalEvent.key.startsWith("Arrow")) setFollowing(false); },
    zoomstart: () => { zooming.current = true; },
    zoomend: () => { zooming.current = false; setZoomTick((n) => n + 1); },
  });
  useEffect(() => {
    const stop = () => setFollowing(false);
    map.on(STOP_FOLLOW, stop);
    return () => { map.off(STOP_FOLLOW, stop); };
  }, [map]);

  useEffect(() => {
    // A zoom in progress is left alone; its end runs this again.
    if (!following || !pos || zooming.current) return;
    const zoom = zoomIn.current ? Math.max(15, map.getZoom()) : map.getZoom();
    const pt = map.project([pos.lat, pos.lng], zoom);
    const center = map.unproject([pt.x, pt.y + coveredBottom / 2], zoom);
    const near = map.project(center, zoom).distanceTo(map.project(map.getCenter(), zoom)) < 4;
    zoomIn.current = false;
    if (near && zoom === map.getZoom()) return;
    map.setView(center, zoom, { animate: !prefersReducedMotion() });
  }, [following, pos, coveredBottom, zoomTick, map]);

  const icon = useMemo(() => userLocationIcon(stale), [stale]);
  return (
    <>
      {pos?.accuracy != null && (
        <Circle
          center={[pos.lat, pos.lng]}
          radius={pos.accuracy}
          interactive={false}
          pathOptions={{ color: stale ? "#8A9099" : "#4A90E2", weight: 1, opacity: 0.4, fillOpacity: 0.1 }}
        />
      )}
      {pos && <Marker position={[pos.lat, pos.lng]} icon={icon} zIndexOffset={1000} interactive={false} />}
      <LocateButton
        userPos={pos}
        bottom={bottom}
        size={size}
        following={following}
        onNoGeo={request}
        onPress={() => {
          zoomIn.current = true;
          setFollowing(true);
          setZoomTick((n) => n + 1);
          request();
        }}
      />
    </>
  );
}

/** Short-lived bubble next to the locate button when there is no position (no permission / no GPS). */
export function GeoErrorBubble({ bottom = 64, kind = "denied" }: { bottom?: number; kind?: GeoFailure }) {
  return (
    <div style={{
      position: "absolute", bottom, right: 12, zIndex: 600,
      background: "rgba(0,0,0,0.8)", color: "#fff",
      padding: "6px 10px", borderRadius: 8, fontSize: 11,
      pointerEvents: "none", whiteSpace: "nowrap",
    }}>
      {kind === "denied" ? "אין הרשאת מיקום" : "לא נמצא מיקום"}
    </div>
  );
}
