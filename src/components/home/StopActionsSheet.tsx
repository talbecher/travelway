import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Map as MapIcon,
  MapPin,
  MapPinOff,
  Navigation,
  X,
} from "lucide-react";
import { BottomSheet } from "@/components/BottomSheet";
import { ClientOnly } from "@/components/ClientOnly";
import { MapSkeleton } from "@/components/MapSkeleton";
import { MarkVisitedButton, type VisitableRec } from "@/components/MarkVisited";
import { useStopVisit } from "@/hooks/use-stop-visit";
import { RecDescription } from "@/components/RecDescription";
import type { MapNearbyRec } from "@/components/DayMap";
import { resolveDayLocation, type StoredLocation } from "@/lib/day-location";
import { stopPoint } from "@/lib/home-stop-location";
import { stopVisitPlan, type StopVisitPlan } from "@/lib/stop-visit";
import { DAY_NEARBY_RECS_KM, stopNearbyRecs, type NearbyRecInput } from "@/lib/day-nearby-recs";
import { fmtDistance } from "@/lib/geo";
import { recTypeIcon } from "@/lib/recommendations";
import { navigationHref } from "@/lib/stop-navigation";
import { requiresLocation } from "@/lib/stop-kind";
import { stopDescription } from "@/lib/stop-description";
import { linkedRecNameConflict } from "@/lib/stop-rec-link";
import { StopRecLinkRow, StopRecUnlinkedRow, useChoiceDialog, useUnlinkStopRec } from "@/components/StopRecLink";

// Leaflet touches window on import — keep it out of server route evaluation.
const DayMap = lazy(() => import("@/components/DayMap"));

export type StopActionsEntry = {
  id: string;
  entry_type: string;
  title: string;
  description?: string | null;
  location_name?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  google_maps_url?: string | null;
  linked_recommendation_id?: string | null;
  linked_hotel_id?: string | null;
  photo_url?: string | null;
  /** Read-time location (withReadLocations), as on the day screen. */
  linked_location?: StoredLocation | null;
  recommendations?: StoredLocation | null;
};

export type StopActionsRec = NearbyRecInput &
  VisitableRec & {
    latitude?: number | string | null;
    longitude?: number | string | null;
    notes?: string | null;
    city?: string | null;
  };

const optionClass =
  "flex min-h-14 w-full items-center gap-3 rounded-xl border border-border bg-card px-3.5 text-right text-[15px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/** Actions for one of today's stops on the home screen: navigate, map with saved recs around it, open the day. */
export function StopActionsSheet({
  dayId,
  entry,
  stopNumber,
  recs,
  recsLoaded = true,
  city = null,
  onClose,
}: {
  dayId: string;
  entry: StopActionsEntry | null;
  stopNumber: number;
  recs: StopActionsRec[];
  /** The trip's saved list has loaded (no "create" while it is unknown). */
  recsLoaded?: boolean;
  /** The day's city (new recommendations from "היינו כאן"). */
  city?: string | null;
  onClose: () => void;
}) {
  const { visitStop, ratingSheet } = useStopVisit();
  const { unlink: unlinkStopRec, relink: relinkStopRec } = useUnlinkStopRec();
  // The stop this sheet just unlinked (its in-sheet "בטל": a modal sheet blocks the toast).
  const [unlinkedFrom, setUnlinkedFrom] = useState<{ entryId: string; recId: string; name: string } | null>(null);
  const { ask: askChoice, dialog: choiceDialog } = useChoiceDialog();
  const [view, setView] = useState<"actions" | "map">("actions");
  const [selectedRecId, setSelectedRecId] = useState<string | null>(null);
  // Keep the last stop while the sheet animates closed.
  const [shown, setShown] = useState(entry);
  useEffect(() => {
    if (entry) {
      setShown(entry);
      setUnlinkedFrom((u) => (u && u.entryId === entry.id ? u : null));
      setView("actions");
      setSelectedRecId(null);
    }
  }, [entry]);

  const linkedRec = useMemo(
    () =>
      shown?.linked_recommendation_id
        ? (recs.find((r) => r.id === shown.linked_recommendation_id) ?? null)
        : null,
    [recs, shown?.linked_recommendation_id],
  );
  const isNote = shown?.entry_type === "note";
  const linkConflict = !!shown && !!linkedRec && linkedRecNameConflict(shown, linkedRec);

  /** "נתק המלצה": the open sheet's copy of the stop follows (and its undo). */
  const follow = (entryId: string) => (linkedId: string | null) =>
    setShown((prev) => (prev && prev.id === entryId ? { ...prev, linked_recommendation_id: linkedId } : prev));
  function unlink() {
    const stop = shown;
    const recId = stop?.linked_recommendation_id;
    if (!stop || !recId) return;
    const name = linkedRec?.name ?? "";
    void unlinkStopRec(stop.id, recId, follow(stop.id)).then((ok) => {
      if (ok) setUnlinkedFrom({ entryId: stop.id, recId, name });
    });
  }
  function relink() {
    const u = unlinkedFrom;
    if (!u) return;
    void relinkStopRec(u.entryId, u.recId, follow(u.entryId)).then((ok) => {
      if (ok) setUnlinkedFrom(null);
    });
  }

  /** "היינו כאן": a stop that names another place than its linked recommendation asks first. */
  function visit(plan: StopVisitPlan<VisitableRec>) {
    if (!shown) return;
    const stop = shown;
    if (plan.kind === "linked" && linkConflict) {
      askChoice({
        title: `התחנה מקושרת ל-${plan.rec.name}`,
        description: `"${stop.title}" נראית כמו מקום אחר. לנתק את ההמלצה לפני סימון הביקור?`,
        choices: [
          { label: "נתק המלצה", primary: true, testId: "visit-unlink", onSelect: unlink },
          {
            label: plan.visited ? `עריכת הדירוג של ${plan.rec.name}` : `סמן ביקור ב-${plan.rec.name}`,
            testId: "visit-keep",
            onSelect: () => {
              onClose();
              void visitStop(stop, plan);
            },
          },
        ],
      });
      return;
    }
    onClose();
    void visitStop(stop, plan);
  }
  const description = stopDescription(shown, linkedRec);
  const point = useMemo(
    // The day screen's source (stopPoint over withReadLocations), else the linked rec in the list.
    () => (shown && !isNote ? (stopPoint(shown) ?? resolveDayLocation(shown, linkedRec)) : null),
    [shown, isNote, linkedRec],
  );
  // "היינו כאן": the same plan as the day screen's stop sheet (attraction / food only).
  const visitPlan = useMemo<StopVisitPlan<VisitableRec>>(
    () =>
      shown
        ? stopVisitPlan(shown, { linkedRec, recs, recsLoaded, city })
        : { kind: "none" },
    [shown, linkedRec, recs, recsLoaded, city],
  );
  // A manual "ניווט" button: coordinates / saved link when there are, else a search by the place name
  // — but only for place types. A note, or a journey (transport / flight) without a location, has
  // nothing to search for.
  const navHref =
    shown && !isNote && (point != null || !!shown.google_maps_url || requiresLocation(shown.entry_type))
      ? navigationHref({
          title: shown.location_name?.trim() || shown.title,
          latitude: point?.lat ?? null,
          longitude: point?.lng ?? null,
          google_maps_url: shown.google_maps_url ?? linkedRec?.google_maps_url ?? null,
        })
      : null;

  const nearby = useMemo(
    () =>
      view === "map" && shown && point
        ? stopNearbyRecs(recs, {
            stop: { id: shown.id, title: shown.title, lat: point.lat, lng: point.lng },
            excludeRecIds: shown.linked_recommendation_id ? [shown.linked_recommendation_id] : [],
          })
        : [],
    [view, shown, point, recs],
  );
  const pins = useMemo<MapNearbyRec[]>(
    () =>
      nearby.map((i) => ({
        id: i.rec.id,
        lat: i.point.lat,
        lng: i.point.lng,
        type: i.rec.type,
        title: i.rec.name,
        emoji: recTypeIcon(i.rec.type),
      })),
    [nearby],
  );
  const selected = selectedRecId ? (nearby.find((i) => i.rec.id === selectedRecId) ?? null) : null;

  return (
    <>
    <BottomSheet
      open={!!entry}
      onOpenChange={(o) => !o && onClose()}
      title={shown?.title ?? ""}
      description="פעולות לתחנה"
    >
      {shown && view === "actions" && (
        <div className="space-y-2 pb-1" data-stop-actions>
          {description && (
            <div className="px-0.5 pb-1" data-stop-description>
              <RecDescription key={shown.id} text={description} />
            </div>
          )}
          {shown.linked_recommendation_id && linkedRec && (
            <StopRecLinkRow recName={linkedRec.name} conflict={linkConflict} onUnlink={unlink} />
          )}
          {!shown.linked_recommendation_id && unlinkedFrom?.entryId === shown.id && (
            <StopRecUnlinkedRow recName={unlinkedFrom.name} onUndo={relink} />
          )}
          {navHref && (
            <a
              href={navHref}
              target="_blank"
              rel="noreferrer"
              className={optionClass}
              onClick={onClose}
            >
              <Navigation
                size={19}
                className="shrink-0 text-[color:var(--accent)]"
                aria-hidden="true"
              />
              <span className="flex-1">נווט ליעד</span>
            </a>
          )}
          {visitPlan.kind !== "none" &&
            (visitPlan.visited ? (
              <button
                type="button"
                className={optionClass}
                onClick={() => visit(visitPlan)}
                aria-label="ביקרתם · עריכת דירוג"
                data-stop-visited
              >
                <MapPin size={19} className="shrink-0 text-action-visited" aria-hidden="true" />
                <span className="flex-1 font-semibold text-action-visited">
                  ביקרתם ✓
                  {typeof visitPlan.rec.rating === "number" && ` · ★${visitPlan.rec.rating}`}
                </span>
                <span className="shrink-0 text-[12px] text-muted-foreground">עריכת דירוג</span>
              </button>
            ) : (
              <button
                type="button"
                className={optionClass}
                onClick={() => visit(visitPlan)}
                data-stop-visit={visitPlan.kind}
              >
                <MapPin size={19} className="shrink-0 text-action-visited" aria-hidden="true" />
                <span className="flex-1">היינו כאן</span>
              </button>
            ))}
          {point ? (
            <button type="button" className={optionClass} onClick={() => setView("map")}>
              <MapIcon
                size={19}
                className="shrink-0 text-[color:var(--accent)]"
                aria-hidden="true"
              />
              <span className="flex-1">מפה והמלצות סביב</span>
              <ChevronLeft
                size={16}
                className="shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            </button>
          ) : (
            <div className={`${optionClass} text-muted-foreground`} data-no-location>
              <MapPinOff size={19} className="shrink-0" aria-hidden="true" />
              <span className="flex-1 text-[14px]">אין מיקום לתחנה</span>
            </div>
          )}
          <Link to="/itinerary/$dayId" params={{ dayId }} className={optionClass} onClick={onClose}>
            <CalendarDays
              size={19}
              className="shrink-0 text-[color:var(--accent)]"
              aria-hidden="true"
            />
            <span className="flex-1">פתח את היום</span>
            <ChevronLeft size={16} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          </Link>
        </div>
      )}

      {shown && view === "map" && point && (
        <div className="space-y-2 pb-1" data-stop-map>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setView("actions");
                setSelectedRecId(null);
              }}
              aria-label="חזרה לפעולות"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground"
            >
              <ChevronRight size={18} />
            </button>
            <p className="min-w-0 flex-1 text-[12px] text-muted-foreground">
              {nearby.length === 0
                ? `אין המלצות שמורות עד ${DAY_NEARBY_RECS_KM} ק״מ מהתחנה`
                : `${nearby.length === 1 ? "המלצה אחת" : `${nearby.length} המלצות`} עד ${DAY_NEARBY_RECS_KM} ק״מ מהתחנה`}
            </p>
          </div>
          {/* data-vaul-no-drag: panning the map must not drag the sheet closed. */}
          <div
            className="h-[300px] overflow-hidden rounded-xl border border-border"
            data-vaul-no-drag
          >
            <ClientOnly fallback={<MapSkeleton />}>
              <Suspense fallback={<MapSkeleton />}>
                <DayMap
                  stops={[
                    {
                      id: shown.id,
                      lat: point.lat,
                      lng: point.lng,
                      type: shown.entry_type,
                      index: stopNumber,
                      title: shown.title,
                    },
                  ]}
                  bottomPadding={16}
                  nearby={pins}
                  selectedNearbyId={selectedRecId}
                  onNearbyTap={setSelectedRecId}
                />
              </Suspense>
            </ClientOnly>
          </div>
          {selected && (
            <div className="space-y-2 rounded-xl border border-border bg-card p-3" data-stop-rec-card>
              <div className="flex items-center gap-3">
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border-2 border-dashed border-border text-[19px]"
                  aria-hidden="true"
                >
                  {recTypeIcon(selected.rec.type)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold">
                    <bdi>{selected.rec.name}</bdi>
                  </p>
                  <p className="text-[12px] text-muted-foreground">
                    {fmtDistance(selected.km)} מהתחנה
                  </p>
                  <RecDescription key={selected.rec.id} text={selected.rec.notes} />
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedRecId(null)}
                  aria-label="סגור כרטיס"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="flex gap-2">
                <a
                  href={navigationHref({
                    title: selected.rec.name,
                    latitude: selected.point.lat,
                    longitude: selected.point.lng,
                    google_maps_url: selected.rec.google_maps_url,
                  })}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-border px-3.5 text-[13px] font-medium"
                >
                  <Navigation size={14} /> נווט
                </a>
                <MarkVisitedButton
                  recId={selected.rec.id}
                  className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-border px-3.5 text-[13px] font-medium"
                />
              </div>
            </div>
          )}
        </div>
      )}
    </BottomSheet>
    {ratingSheet}
    {choiceDialog}
    </>
  );
}
