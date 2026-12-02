import { useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, Bus, ExternalLink, Footprints, LocateFixed, Map as MapIcon, TrainFront } from "lucide-react";
import { BottomSheet } from "@/components/BottomSheet";
import type { LatLng } from "@/lib/coords";
import { fmtDistance, geoFailureKind, type GeoFailure } from "@/lib/geo";
import { autoLocateIfGranted } from "@/lib/geo-permission";
import {
  arrivalLeg,
  arrivalLinks,
  arrivalOrigins,
  MY_LOCATION_ID,
  shortLabel,
  type ArrivalPoint,
  type OriginHotel,
  type OriginStop,
} from "@/lib/arrival-options";

type GeoState = "idle" | "locating" | GeoFailure;

/**
 * "איך מגיעים לכאן" for one located stop: pick where from (my location by default, the day's
 * other located stops, tonight's hotel), ⇄ to go from here instead, then the segment sheet's
 * external links built from the two points. Links only; nothing is written.
 */
export function ArrivalSheet({
  target,
  stops,
  hotel,
  isJapan,
  onClose,
}: {
  target: { id: string; title: string; point: LatLng };
  stops: readonly OriginStop[];
  hotel?: OriginHotel | null;
  isJapan?: boolean;
  onClose: () => void;
}) {
  const [myPoint, setMyPoint] = useState<LatLng | null>(null);
  const [geo, setGeo] = useState<GeoState>("idle");
  const [originId, setOriginId] = useState<string>(MY_LOCATION_ID);
  const [reversed, setReversed] = useState(false);

  // Already granted → use the position without prompting; otherwise wait for a tap.
  useEffect(() => autoLocateIfGranted(setMyPoint), []);

  const origins = useMemo(
    () => arrivalOrigins({ targetId: target.id, targetPoint: target.point, stops, hotel, myPoint }),
    [target.id, target.point, stops, hotel, myPoint],
  );
  const origin = origins.find((o) => o.id === originId) ?? origins[0];
  const targetPoint: ArrivalPoint = { id: target.id, kind: "stop", name: target.title, label: shortLabel(target.title), point: target.point };
  const { from, to } = arrivalLeg(origin, targetPoint, reversed);
  const links = arrivalLinks(from, to, { isJapan });

  function locate() {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeo("unavailable");
      return;
    }
    setGeo("locating");
    try {
      navigator.geolocation.getCurrentPosition(
        (p) => {
          setMyPoint({ lat: p.coords.latitude, lng: p.coords.longitude });
          setGeo("idle");
        },
        (err) => setGeo(geoFailureKind(err)),
        { timeout: 10_000, maximumAge: 60_000 },
      );
    } catch {
      setGeo("unavailable");
    }
  }

  function pick(o: ArrivalPoint) {
    setOriginId(o.id);
    if (o.kind === "me" && !myPoint && geo !== "locating") locate();
  }

  const rowCls = "w-full min-h-11 rounded-xl border border-border bg-card text-[13px] flex items-center gap-2 px-3";
  const meSelected = origin.kind === "me";

  return (
    <BottomSheet open onOpenChange={(o) => !o && onClose()} title="איך מגיעים לכאן">
      <div className="pb-3 flex flex-col gap-3" dir="rtl" data-arrival-sheet>
        <div className="rounded-xl bg-[color:var(--surface-2)] px-3 py-2 text-[12px] leading-tight flex items-center gap-2">
          <div className="flex-1 min-w-0">
            <div className="flex gap-1.5">
              <span className="text-muted-foreground shrink-0">מ־</span>
              <span className="min-w-0 break-words font-medium" data-arrival-from>{from.name}</span>
            </div>
            <div className="flex gap-1.5 mt-1">
              <span className="text-muted-foreground shrink-0">אל־</span>
              <span className="min-w-0 break-words font-medium" data-arrival-to>{to.name}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setReversed((v) => !v)}
            aria-label={reversed ? "החלף כיוון: אל התחנה" : "החלף כיוון: מכאן אל…"}
            aria-pressed={reversed}
            data-arrival-swap
            className="shrink-0 w-11 h-11 rounded-full border border-border bg-card text-[color:var(--accent)] inline-flex items-center justify-center"
          >
            <ArrowLeftRight size={18} />
          </button>
        </div>

        <div>
          <div className="text-[12px] text-muted-foreground mb-1.5">{reversed ? "מכאן אל…" : "מאיפה?"}</div>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={reversed ? "יעד" : "מוצא"}>
            {origins.map((o) => {
              const active = o.id === origin.id;
              return (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => pick(o)}
                  data-arrival-origin={o.kind}
                  className={
                    "min-h-11 max-w-full px-3 rounded-full border text-[13px] inline-flex items-center gap-1.5 transition-colors " +
                    (active
                      ? "border-[color:var(--accent)] bg-[color:var(--accent)]/15 text-foreground font-medium"
                      : "border-border bg-card text-muted-foreground")
                  }
                >
                  {o.kind === "me" && <LocateFixed size={14} className="shrink-0 text-[color:var(--accent)]" />}
                  {o.kind === "hotel" && <span aria-hidden="true">🏨</span>}
                  {o.time && <span dir="ltr" className="tabular-nums text-[12px] opacity-80 shrink-0">{o.time}</span>}
                  <span className="truncate">{o.label}</span>
                </button>
              );
            })}
          </div>
          {meSelected && !myPoint && (
            <div className="text-[11px] text-muted-foreground mt-1.5" data-arrival-geo={geo}>
              {geo === "locating"
                ? "מאתרים את המיקום שלכם…"
                : geo === "denied"
                  ? "אין הרשאת מיקום. הקישורים של Google ישתמשו במיקום הנוכחי שלכם בטלפון."
                  : geo === "unavailable"
                    ? "המיקום לא זמין כרגע. הקישורים של Google ישתמשו במיקום הנוכחי שלכם בטלפון."
                    : "בלי מיקום מדויק: הקישורים של Google ישתמשו במיקום הנוכחי שלכם בטלפון."}
              {geo !== "locating" && (
                <button type="button" onClick={locate} className="min-h-11 ms-1 text-[color:var(--accent)] font-medium">
                  אתרו אותי
                </button>
              )}
            </div>
          )}
        </div>

        <a href={links.walking} target="_blank" rel="noopener noreferrer" className={rowCls} data-arrival-link="walking">
          <Footprints size={16} className="shrink-0 text-[color:var(--accent)]" />
          <span className="flex-1 min-w-0 truncate">הליכה ב‑Google Maps</span>
          <ExternalLink size={12} className="shrink-0 text-muted-foreground" />
        </a>
        <a href={links.transit} target="_blank" rel="noopener noreferrer" className={rowCls} data-arrival-link="transit">
          <Bus size={16} className="shrink-0 text-[color:var(--accent)]" />
          <span className="flex-1 min-w-0 truncate">תחבורה ציבורית ב‑Google Maps</span>
          <ExternalLink size={12} className="shrink-0 text-muted-foreground" />
        </a>
        {(links.rome2rio || links.navitime) && (
          <div className="text-[11px] text-muted-foreground pt-0.5">שירותי תכנון נסיעה</div>
        )}
        {links.navitime && (
          <a href={links.navitime} target="_blank" rel="noopener noreferrer" className={rowCls + " !min-h-11 !text-[12px]"} data-arrival-link="navitime">
            <TrainFront size={15} className="shrink-0 text-muted-foreground" />
            <span className="flex-1 min-w-0 truncate">NAVITIME</span>
            <ExternalLink size={12} className="shrink-0 text-muted-foreground" />
          </a>
        )}
        {links.rome2rio && (
          <a href={links.rome2rio} target="_blank" rel="noopener noreferrer" className={rowCls + " !min-h-11 !text-[12px]"} data-arrival-link="rome2rio">
            <MapIcon size={15} className="shrink-0 text-muted-foreground" />
            <span className="flex-1 min-w-0 truncate">Rome2Rio</span>
            <ExternalLink size={12} className="shrink-0 text-muted-foreground" />
          </a>
        )}
        {links.km != null && (
          <div className="text-[11px] text-muted-foreground" data-arrival-km>
            מרחק אווירי <span dir="ltr" className="tabular-nums">{fmtDistance(links.km)}</span> — קו ישר, לא אורך מסלול ולא זמן הגעה.
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
