import { useEffect, useRef, useState } from "react";
import { MapContainer, TileLayer, Marker, Circle, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import { TYPE_PIN_COLOR } from "@/lib/coords";
import { GeoErrorBubble, LocateButton, userLocationIcon, type UserPos } from "@/components/map-user-location";
import { autoLocateIfGranted } from "@/lib/geo-permission";

/**
 * Leaflet map for one day stop and the saved recommendations around it ("הצג במפה").
 * Imports Leaflet, so it must only be loaded dynamically behind ClientOnly + Suspense.
 */

export type FocusStop = { lat: number; lng: number; type: string; title: string };
export type FocusRec = {
  id: string;
  lat: number;
  lng: number;
  type: string;
  title: string;
  emoji: string;
  visited: boolean;
  added: boolean;
};

const SELECT_RING = "#FF7A5C";
const REC_COLOR: Record<string, string> = { food: "#FF6B6B", hotel: "#E0B400", attraction: "#6C63FF" };

function esc(s: string): string {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const LABEL_STYLE =
  "position:absolute;left:50%;transform:translateX(-50%);max-width:150px;white-space:nowrap;overflow:hidden;" +
  "text-overflow:ellipsis;background:#fff;color:#1a1a23;border:1px solid rgba(0,0,0,0.12);border-radius:999px;" +
  "padding:2px 8px;font-size:11px;font-weight:600;box-shadow:0 2px 6px rgba(0,0,0,0.2);";

/** The stop itself: larger, type-colored, coral ring, label always shown. Not interactive. */
function stopIcon(stop: FocusStop): L.DivIcon {
  const color = TYPE_PIN_COLOR[stop.type] ?? "#6C63FF";
  return L.divIcon({
    className: "day-pin-wrap",
    html:
      `<div role="img" aria-label="${esc(`התחנה: ${stop.title}`)}" data-focus-stop style="position:relative;width:0;height:0;">` +
      `<div style="position:absolute;left:-22px;top:-22px;width:44px;height:44px;border-radius:50%;background:${color};` +
      `border:3px solid #fff;box-shadow:0 2px 10px rgba(0,0,0,0.35);outline:3px solid ${SELECT_RING};outline-offset:2px;` +
      `display:flex;align-items:center;justify-content:center;color:#fff;font-size:20px;line-height:1;">★</div>` +
      `<div style="${LABEL_STYLE}top:30px;">${esc(stop.title)}</div></div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

/**
 * Recommendation pin: rounded square with the type emoji and a dashed ring (same language as the
 * day map's nearby layer). Visited → green check badge; added → solid green with "נוסף ✓".
 * The hit area is 44×44 even when the visible square is smaller.
 */
function recIcon(rec: FocusRec, selected: boolean): L.DivIcon {
  const color = rec.added ? "#2E9E5B" : REC_COLOR[rec.type] ?? "#6C63FF";
  const size = selected ? 38 : 30;
  const half = size / 2;
  const state = rec.added ? " · נוסף ליום" : rec.visited ? " · ביקרנו" : "";
  const badge = rec.added || rec.visited
    ? `<div style="position:absolute;left:${half - 8}px;top:${-half - 6}px;width:16px;height:16px;border-radius:50%;` +
      `background:#2E9E5B;color:#fff;border:1.5px solid #fff;font-size:10px;font-weight:700;line-height:1;` +
      `display:flex;align-items:center;justify-content:center;">✓</div>`
    : "";
  const label = rec.added
    ? `<div style="${LABEL_STYLE}top:${half + 6}px;color:#1f7a45;">נוסף ✓</div>`
    : selected
      ? `<div style="${LABEL_STYLE}top:${half + 6}px;">${esc(rec.title)}</div>`
      : "";
  return L.divIcon({
    className: "day-pin-wrap",
    html:
      `<div role="img" aria-label="${esc(`המלצה: ${rec.title}${state}`)}" data-focus-rec="${esc(rec.id)}" ` +
      `${rec.added ? "data-focus-rec-added " : ""}${rec.visited ? "data-focus-rec-visited " : ""}` +
      `style="position:relative;width:0;height:0;">` +
      `<div style="position:absolute;left:-22px;top:-22px;width:44px;height:44px;"></div>` +
      `<div style="position:absolute;left:${-half}px;top:${-half}px;width:${size}px;height:${size}px;border-radius:9px;` +
      `background:${rec.added ? "#E7F6EC" : "#fff"};border:2px ${rec.added ? "solid" : "dashed"} ${color};` +
      `box-shadow:0 1px 5px rgba(0,0,0,0.25);display:flex;align-items:center;justify-content:center;` +
      `font-size:${selected ? 19 : 15}px;line-height:1;${rec.visited && !rec.added ? "opacity:.75;" : ""}` +
      (selected ? `outline:3px solid ${SELECT_RING};outline-offset:2px;` : "") +
      `">${esc(rec.emoji)}</div>${badge}${label}</div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Keeps the selected pin clear of the bottom card without changing the zoom. */
function FocusSelected({ rec, bottomPadding }: { rec: FocusRec | null; bottomPadding: number }) {
  const map = useMap();
  const key = rec ? `${rec.id}:${rec.lat},${rec.lng}` : "";
  useEffect(() => {
    if (!rec) return;
    const timer = setTimeout(() => {
      try {
        const zoom = map.getZoom();
        const pt = map.project([rec.lat, rec.lng], zoom);
        map.panTo(map.unproject([pt.x, pt.y + bottomPadding / 2], zoom), { animate: !prefersReducedMotion() });
      } catch (e) {
        console.warn("focus rec failed", e);
      }
    }, 120);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, map]);
  return null;
}

/** A tap on empty map closes the recommendation card (pin taps do not reach the map). */
function DeselectOnMapTap({ onSelect }: { onSelect: (id: string | null) => void }) {
  useMapEvents({ click: () => onSelect(null) });
  return null;
}

/** Re-centers on the stop with the neighborhood zoom (button). */
function RecenterButton({ stop, bottom }: { stop: FocusStop; bottom: number }) {
  const map = useMap();
  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        map.setView([stop.lat, stop.lng], 15, { animate: !prefersReducedMotion() });
      }}
      aria-label="חזרה לתחנה"
      style={{
        position: "absolute", bottom, right: 12, zIndex: 500,
        width: 44, height: 44, borderRadius: 999,
        background: "#fff", border: "1px solid rgba(0,0,0,0.15)",
        boxShadow: "0 2px 8px rgba(0,0,0,0.25)",
        display: "flex", alignItems: "center", justifyContent: "center",
        cursor: "pointer", color: SELECT_RING, fontSize: 18, lineHeight: 1,
      }}
    >
      ★
    </button>
  );
}

/** "My location": permission asked only on tap; never changes the initial framing. */
function FocusLocate({ bottom, onGeoError }: { bottom: number; onGeoError: () => void }) {
  const map = useMap();
  const [pos, setPos] = useState<UserPos | null>(null);
  const locatingRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);
  // Permission already granted → show the dot on open, without moving the map (never prompts).
  useEffect(() => autoLocateIfGranted((next) => setPos((cur) => cur ?? next)), []);
  const request = () => {
    if (locatingRef.current) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) { onGeoError(); return; }
    locatingRef.current = true;
    navigator.geolocation.getCurrentPosition(
      (p) => {
        locatingRef.current = false;
        if (!mountedRef.current) return;
        const next = { lat: p.coords.latitude, lng: p.coords.longitude };
        setPos(next);
        map.setView([next.lat, next.lng], 15, { animate: !prefersReducedMotion() });
      },
      () => {
        locatingRef.current = false;
        if (mountedRef.current) onGeoError();
      },
      { timeout: 8000, maximumAge: 60_000 },
    );
  };
  return (
    <>
      {pos && <Marker position={[pos.lat, pos.lng]} icon={userLocationIcon()} zIndexOffset={1000} interactive={false} />}
      <LocateButton userPos={pos} bottom={bottom} onNoGeo={request} size={44} />
    </>
  );
}

export default function StopFocusMap({
  stop,
  recs,
  radiusKm,
  selectedId,
  onSelect,
  bottomPadding = 0,
}: {
  stop: FocusStop;
  recs: FocusRec[];
  radiusKm: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Height covered by the bottom card, so controls and the focused pin stay clear of it. */
  bottomPadding?: number;
}) {
  const [geoError, setGeoError] = useState(false);
  useEffect(() => {
    if (!geoError) return;
    const t = setTimeout(() => setGeoError(false), 2500);
    return () => clearTimeout(t);
  }, [geoError]);
  const selected = recs.find((r) => r.id === selectedId) ?? null;
  const controlsBottom = bottomPadding + 16;

  return (
    <div className="relative h-full w-full" dir="ltr" data-stop-focus-map>
      <MapContainer
        center={[stop.lat, stop.lng]}
        zoom={15}
        scrollWheelZoom
        zoomControl={false}
        maxZoom={19}
        minZoom={3}
        style={{ height: "100%", width: "100%", background: "#EDEDED" }}
      >
        <TileLayer
          attribution="&copy; OpenStreetMap &copy; CartoDB"
          url={`https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=${import.meta.env.VITE_CARTO_API_KEY}`}
          maxZoom={19}
          minZoom={3}
        />
        <DeselectOnMapTap onSelect={onSelect} />
        <Circle
          center={[stop.lat, stop.lng]}
          radius={radiusKm * 1000}
          pathOptions={{ color: SELECT_RING, weight: 1.5, opacity: 0.6, fillOpacity: 0.04, dashArray: "6 6" }}
          interactive={false}
        />
        {recs.map((r) => (
          <Marker
            key={`${r.id}:${r.id === selectedId ? 1 : 0}:${r.added ? 1 : 0}:${r.visited ? 1 : 0}`}
            position={[r.lat, r.lng]}
            icon={recIcon(r, r.id === selectedId)}
            zIndexOffset={r.id === selectedId ? 800 : 0}
            eventHandlers={{ click: () => onSelect(r.id) }}
          />
        ))}
        <Marker position={[stop.lat, stop.lng]} icon={stopIcon(stop)} zIndexOffset={600} interactive={false} />
        <FocusSelected rec={selected} bottomPadding={bottomPadding} />
        <RecenterButton stop={stop} bottom={controlsBottom + 52} />
        <FocusLocate bottom={controlsBottom} onGeoError={() => setGeoError(true)} />
        {geoError && <GeoErrorBubble bottom={controlsBottom + 52} />}
      </MapContainer>
    </div>
  );
}
