import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Check, Clock, Navigation, Plus, X } from "lucide-react";
import { ClientOnly } from "@/components/ClientOnly";
import { MapSkeleton } from "@/components/MapSkeleton";
import { MarkVisitedButton } from "@/components/MarkVisited";
import { RecDescription } from "@/components/RecDescription";
import type { Tables } from "@/integrations/supabase/types";
import { assertOnline } from "@/hooks/use-online";
import { fmtDistance } from "@/lib/geo";
import { navigationHref } from "@/lib/stop-navigation";
import { DAY_NEARBY_RECS_KM } from "@/lib/day-nearby-recs";
import { addRecommendationAfterStop, recTypeIcon, removeDayEntry } from "@/lib/recommendations";
import { insertAfterTime, stopMapRecs, suggestTimeAfter } from "@/lib/stop-map";
import type { FocusRec } from "@/components/StopFocusMap";

// Leaflet touches window on import: load the map only in the browser, on demand.
const StopFocusMap = lazy(() => import("@/components/StopFocusMap"));

export type StopMapTarget = {
  id: string;
  title: string;
  entry_type: string;
  time_of_day: string | null;
  lat: number;
  lng: number;
};

type Rec = Tables<"recommendations">;

function typeLabel(t: string): string {
  return t === "food" ? "אוכל" : t === "hotel" ? "לינה" : "אטרקציה";
}

/**
 * "הצג במפה" for one day stop: a full-screen map centered on the stop with the saved
 * recommendations within 1.5 km (not already in the day, not skipped), "my location", and a
 * card per recommendation that can add it to this day right after the stop.
 *
 * Sits below BottomSheet (z 1000) so the rating sheet opened by "היינו כאן" stays on top.
 */
export function StopMapSheet({
  stop,
  dayId,
  recs,
  recsLoaded,
  dayRecIds,
  onClose,
}: {
  stop: StopMapTarget;
  dayId: string;
  recs: Rec[];
  recsLoaded: boolean;
  /** Recommendations linked to the day's entries (live). */
  dayRecIds: ReadonlySet<string>;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  // recId → new day entry id, for recommendations added from this map (kept on the map as "נוסף ✓").
  const [added, setAdded] = useState<Map<string, string>>(() => new Map());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [timeChoice, setTimeChoice] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [cardHeight, setCardHeight] = useState(0);

  const items = useMemo(() => {
    const exclude = new Set([...dayRecIds].filter((id) => !added.has(id)));
    return stopMapRecs(recs, {
      stop: { id: stop.id, title: stop.title, lat: stop.lat, lng: stop.lng },
      dayRecIds: exclude,
    });
  }, [recs, dayRecIds, added, stop.id, stop.title, stop.lat, stop.lng]);

  const pins = useMemo<FocusRec[]>(
    () =>
      items.map((i) => ({
        id: i.rec.id,
        lat: i.point.lat,
        lng: i.point.lng,
        type: i.rec.type,
        title: i.rec.name,
        emoji: recTypeIcon(i.rec.type),
        visited: i.visited,
        added: added.has(i.rec.id),
      })),
    [items, added],
  );

  const selected = selectedId ? items.find((i) => i.rec.id === selectedId) ?? null : null;
  const suggested = suggestTimeAfter(stop.time_of_day);
  const timeCheck = insertAfterTime(stop.time_of_day, timeChoice);

  useEffect(() => { setTimeChoice(""); }, [selectedId]);
  useEffect(() => {
    if (selectedId && !items.some((i) => i.rec.id === selectedId)) setSelectedId(null);
  }, [items, selectedId]);

  // Escape closes the card first, then the map; lock the page scroll while open.
  useEffect(() => {
    closeRef.current?.focus();
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => { document.documentElement.style.overflow = prev; };
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("[data-vaul-drawer]")) return;
      if (selectedId) setSelectedId(null);
      else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedId, onClose]);

  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) { setCardHeight(0); return; }
    const measure = () => setCardHeight(el.offsetHeight);
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [selectedId]);

  const refreshDay = () => {
    qc.invalidateQueries({ queryKey: ["day-entries", dayId] });
    qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
    qc.invalidateQueries({ queryKey: ["linked-recs"] });
  };

  async function addAfter(rec: Rec) {
    if (busyRef.current || added.has(rec.id)) return;
    if (dayRecIds.has(rec.id)) {
      toast.info("כבר ביום הזה");
      return;
    }
    if (!timeCheck.ok || !assertOnline()) return;
    busyRef.current = true;
    setBusy(true);
    let entryId: string;
    let byTime = false;
    try {
      ({ entryId, byTime } = await addRecommendationAfterStop(rec, dayId, stop.id, timeCheck.time));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "שגיאה בהוספה");
      return;
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
    setAdded((prev) => new Map(prev).set(rec.id, entryId));
    refreshDay();
    toast.success(byTime ? `נוסף לפי השעה ${timeCheck.ok ? timeCheck.time ?? "" : ""}`.trim() : `נוסף אחרי ${stop.title}`, {
      action: {
        label: "בטל",
        onClick: async () => {
          try {
            await removeDayEntry(entryId);
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "שגיאה בביטול");
            return;
          }
          setAdded((prev) => {
            const next = new Map(prev);
            next.delete(rec.id);
            return next;
          });
          refreshDay();
        },
      },
    });
  }

  const timeError =
    !timeCheck.ok && timeCheck.reason === "before-stop"
      ? `השעה מוקדמת מ-${stop.time_of_day?.slice(0, 5)}`
      : !timeCheck.ok
        ? "שעה לא תקינה"
        : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`מפה סביב ${stop.title}`}
      dir="rtl"
      className="fixed inset-0 z-[900] flex flex-col bg-surface text-foreground"
      data-stop-map-sheet
    >
      <header className="shrink-0 flex items-center gap-2 border-b border-border bg-surface px-2 pt-[env(safe-area-inset-top)]">
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="סגור מפה"
          className="w-11 h-11 rounded-full flex items-center justify-center hover:bg-[color:var(--surface-2)]"
          data-stop-map-close
        >
          <X size={20} />
        </button>
        <div className="min-w-0 flex-1 py-2">
          <div className="text-[15px] font-semibold truncate">
            סביב <bdi>{stop.title}</bdi>
          </div>
          <div className="text-[12px] text-muted-foreground" aria-live="polite">
            {!recsLoaded
              ? "טוען המלצות…"
              : pins.length === 0
                ? `אין המלצות שמורות עד ${DAY_NEARBY_RECS_KM} ק״מ`
                : `${pins.length} המלצות שמורות עד ${DAY_NEARBY_RECS_KM} ק״מ`}
          </div>
        </div>
      </header>

      <div className="relative flex-1 min-h-0">
        <ClientOnly fallback={<MapSkeleton />}>
          <Suspense fallback={<MapSkeleton />}>
            <StopFocusMap
              stop={{ lat: stop.lat, lng: stop.lng, type: stop.entry_type, title: stop.title }}
              recs={pins}
              radiusKm={DAY_NEARBY_RECS_KM}
              selectedId={selectedId}
              onSelect={setSelectedId}
              bottomPadding={cardHeight}
            />
          </Suspense>
        </ClientOnly>

        {selected && (
          <div
            ref={cardRef}
            className="absolute inset-x-0 bottom-0 z-10 px-3 pb-[max(12px,env(safe-area-inset-bottom))]"
          >
            <div
              className="rounded-2xl border border-border bg-card shadow-[0_8px_30px_rgba(0,0,0,0.25)] p-3 space-y-2"
              data-stop-map-card
            >
              <div className="flex items-start gap-3">
                <span
                  className="w-11 h-11 rounded-lg border-2 border-dashed border-border bg-[color:var(--surface-2)] flex items-center justify-center text-[20px] shrink-0"
                  aria-hidden
                >
                  {recTypeIcon(selected.rec.type)}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-[15px] font-semibold truncate">
                    <bdi>{selected.rec.name}</bdi>
                  </div>
                  <div className="text-[12px] text-muted-foreground truncate">
                    {typeLabel(selected.rec.type)} ·{" "}
                    <bdi className="tabular-nums">{fmtDistance(selected.km)}</bdi> מהתחנה
                    {selected.visited && <span className="text-action-visited font-medium"> · ביקרנו ✓</span>}
                  </div>
                  <RecDescription key={selected.rec.id} text={selected.rec.notes} />
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  aria-label="סגור כרטיס"
                  className="w-11 h-11 -m-1 rounded-full flex items-center justify-center text-muted-foreground shrink-0"
                >
                  <X size={18} />
                </button>
              </div>

              {stop.time_of_day && !added.has(selected.rec.id) && (
                <fieldset className="space-y-1.5" data-stop-map-time>
                  <legend className="text-[12px] text-muted-foreground flex items-center gap-1">
                    <Clock size={12} aria-hidden /> שעה (התחנה ב-
                    <span dir="ltr" className="tabular-nums">{stop.time_of_day.slice(0, 5)}</span>)
                  </legend>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-pressed={timeChoice === ""}
                      onClick={() => setTimeChoice("")}
                      className={`min-h-11 px-3 rounded-full border text-[13px] ${timeChoice === "" ? "border-[color:var(--accent)] bg-[color:var(--accent)]/10 text-[color:var(--accent)] font-medium" : "border-border bg-background"}`}
                    >
                      בלי שעה
                    </button>
                    {suggested && (
                      <button
                        type="button"
                        aria-pressed={timeChoice === suggested}
                        onClick={() => setTimeChoice(suggested)}
                        className={`min-h-11 px-3 rounded-full border text-[13px] tabular-nums ${timeChoice === suggested ? "border-[color:var(--accent)] bg-[color:var(--accent)]/10 text-[color:var(--accent)] font-medium" : "border-border bg-background"}`}
                      >
                        <span dir="ltr">{suggested}</span>
                      </button>
                    )}
                    <input
                      type="time"
                      value={timeChoice}
                      onChange={(e) => setTimeChoice(e.target.value)}
                      aria-label="שעה אחרת"
                      dir="ltr"
                      className="min-h-11 px-2 rounded-lg border border-border bg-background text-[13px] tabular-nums"
                    />
                  </div>
                  {timeError && (
                    <p className="text-[12px] text-[color:var(--accent-2)]" role="alert">{timeError}</p>
                  )}
                </fieldset>
              )}

              {added.has(selected.rec.id) ? (
                <div
                  className="min-h-11 rounded-xl bg-action-visited/15 text-action-visited font-semibold text-[14px] flex items-center justify-center gap-1.5"
                  data-stop-map-added
                >
                  <Check size={16} /> נוסף ✓ אחרי <bdi className="truncate max-w-[50%]">{stop.title}</bdi>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void addAfter(selected.rec)}
                  disabled={busy || !timeCheck.ok}
                  className="w-full min-h-11 rounded-xl bg-[color:var(--accent)] text-white font-semibold text-[14px] flex items-center justify-center gap-1.5 px-3 disabled:opacity-60"
                  data-stop-map-add
                >
                  <Plus size={16} />
                  <span className="truncate">הוסף אחרי <bdi>{stop.title}</bdi></span>
                </button>
              )}

              <div className="flex items-center gap-2">
                <a
                  href={navigationHref({
                    title: selected.rec.name,
                    latitude: selected.point.lat,
                    longitude: selected.point.lng,
                    google_maps_url: selected.rec.google_maps_url,
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-h-11 rounded-xl border border-border bg-card text-[13px] inline-flex items-center justify-center gap-1.5"
                >
                  <Navigation size={14} /> נווט
                </a>
                <MarkVisitedButton
                  recId={selected.rec.id}
                  className="flex-1 min-h-11 rounded-xl border border-border bg-card text-[13px] inline-flex items-center justify-center gap-1.5"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
