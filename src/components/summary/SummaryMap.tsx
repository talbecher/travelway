import { useEffect, useMemo, useState } from "react";
import { MapContainer, TileLayer, Polyline, CircleMarker, Marker, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import type { LatLng } from "@/lib/coords";

/**
 * Trip summary map: a line through the city centers in trip order, a labelled dot per city and
 * small pins for visited places, fitted to the whole trip. No user location.
 * Imports Leaflet, so it must only be loaded dynamically behind ClientOnly + Suspense.
 */
export type SummaryMapProps = {
  route: Array<{ city: string; center: LatLng | null }>;
  places: Array<{ id: string; name: string; point: LatLng | null }>;
};

const ACCENT = "#E8614D";

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function cityIcon(name: string, n: number): L.DivIcon {
  return L.divIcon({
    className: "day-pin-wrap",
    html:
      `<div role="img" aria-label="${esc(name)}" style="position:relative;width:0;height:0;">` +
      `<div style="position:absolute;left:-13px;top:-13px;width:26px;height:26px;border-radius:50%;background:${ACCENT};` +
      `border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,0.3);color:#fff;font:700 12px/21px Inter,sans-serif;text-align:center;">${n}</div>` +
      `<div dir="rtl" style="position:absolute;left:50%;top:15px;transform:translateX(-50%);white-space:nowrap;background:#fff;color:#1a1a23;` +
      `border-radius:999px;padding:1px 7px;font-size:11px;font-weight:600;box-shadow:0 1px 4px rgba(0,0,0,0.2);">${esc(name)}</div></div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

/** Box a numbered marker plus its label takes on screen, px (half-width, height below the point). */
const LABEL_HALF_W = 32;
const LABEL_H = 36;

/**
 * Numbered, labelled city markers. A city whose marker would cover an earlier one at the current
 * zoom is drawn as a small dot without a label (the numbered city cards below list it).
 */
function CityMarkers({ cities }: { cities: Array<{ city: string; center: LatLng; n: number }> }) {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()), moveend: () => setZoom(map.getZoom()) });
  const compact = useMemo(() => {
    const shown: L.Point[] = [];
    const out = new Set<string>();
    for (const c of cities) {
      const pt = map.latLngToContainerPoint([c.center.lat, c.center.lng]);
      const hit = shown.some((o) => Math.abs(o.x - pt.x) < LABEL_HALF_W * 2 && Math.abs(o.y - pt.y) < LABEL_H);
      if (hit) out.add(c.city);
      else shown.push(pt);
    }
    return out;
    // zoom drives the recompute; map is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cities, zoom, map]);
  return (
    <>
      {cities.map((c) =>
        compact.has(c.city) ? (
          <CircleMarker
            key={c.city}
            center={[c.center.lat, c.center.lng]}
            radius={6}
            pathOptions={{ color: "#fff", weight: 2, fillColor: ACCENT, fillOpacity: 1 }}
            interactive={false}
          />
        ) : (
          <Marker key={c.city} position={[c.center.lat, c.center.lng]} icon={cityIcon(c.city, c.n)} interactive={false} keyboard={false} zIndexOffset={500} />
        ),
      )}
    </>
  );
}

function FitAll({ points }: { points: LatLng[] }) {
  const map = useMap();
  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) map.setView([points[0].lat, points[0].lng], 12);
    else map.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number])), { padding: [36, 36], maxZoom: 13 });
  }, [map, points]);
  return null;
}

export default function SummaryMap({ route, places }: SummaryMapProps) {
  const line = useMemo(() => route.map((r) => r.center).filter((p): p is LatLng => !!p), [route]);
  // One labelled marker per city (first stay), numbered in trip order.
  const cities = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ city: string; center: LatLng; n: number }> = [];
    for (const r of route) {
      if (!r.center || seen.has(r.city)) continue;
      seen.add(r.city);
      out.push({ city: r.city, center: r.center, n: out.length + 1 });
    }
    return out;
  }, [route]);
  const pins = useMemo(() => places.filter((p): p is typeof p & { point: LatLng } => !!p.point), [places]);
  const all = useMemo(() => [...line, ...pins.map((p) => p.point)], [line, pins]);
  const start = all[0] ?? { lat: 0, lng: 0 };

  return (
    <div className="h-full w-full" dir="ltr" data-summary-map>
      <MapContainer
        center={[start.lat, start.lng]}
        zoom={5}
        scrollWheelZoom={false}
        zoomControl={false}
        attributionControl
        maxZoom={18}
        minZoom={2}
        style={{ height: "100%", width: "100%", background: "#EDEDED" }}
      >
        <TileLayer
          attribution="&copy; OpenStreetMap &copy; CartoDB"
          url={`https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=${import.meta.env.VITE_CARTO_API_KEY}`}
          maxZoom={18}
          minZoom={2}
        />
        {line.length > 1 && <Polyline positions={line.map((p): [number, number] => [p.lat, p.lng])} pathOptions={{ color: ACCENT, weight: 3, opacity: 0.85, dashArray: "8 6" }} />}
        {pins.map((p) => (
          <CircleMarker
            key={p.id}
            center={[p.point.lat, p.point.lng]}
            radius={4}
            pathOptions={{ color: "#fff", weight: 1.5, fillColor: "#2E9E5B", fillOpacity: 0.95 }}
            interactive={false}
          />
        ))}
        <FitAll points={all} />
        <CityMarkers cities={cities} />
      </MapContainer>
    </div>
  );
}
