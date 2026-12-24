import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Navigation, X } from "lucide-react";
import { ClientOnly } from "@/components/ClientOnly";
import { MapSkeleton } from "@/components/MapSkeleton";
import { RecDescription } from "@/components/RecDescription";
import type { FocusRec } from "@/components/StopFocusMap";
import type { Tables } from "@/integrations/supabase/types";
import { DAY_NEARBY_RECS_KM } from "@/lib/day-nearby-recs";
import { fmtDistance } from "@/lib/geo";
import { recTypeIcon } from "@/lib/recommendations";
import { recsAroundPlace, type SearchPlace } from "@/lib/search-place";
import { navigationHref } from "@/lib/stop-navigation";

// Leaflet touches window on import: load the map only in the browser, on demand.
const StopFocusMap = lazy(() => import("@/components/StopFocusMap"));

type Rec = Tables<"recommendations">;

const typeLabel = (t: string) => (t === "food" ? "אוכל" : t === "hotel" ? "לינה" : "אטרקציה");

/**
 * A search result on a full-screen map, with the saved recommendations around it. Read-only:
 * navigation and recommendation details. Saved data only — opening it never calls Google.
 */
export function PlaceMapSheet({
  place,
  recs,
  recsLoaded,
  onClose,
}: {
  place: SearchPlace;
  recs: Rec[];
  recsLoaded: boolean;
  onClose: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [cardHeight, setCardHeight] = useState(0);

  const { items, nearest } = useMemo(() => recsAroundPlace(recs, place, DAY_NEARBY_RECS_KM), [recs, place]);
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
        added: false,
      })),
    [items],
  );
  const selected = selectedId ? items.find((i) => i.rec.id === selectedId) ?? null : null;
  const own = place.recId ? recs.find((r) => r.id === place.recId) ?? null : null;
  // The card shows a tapped recommendation, otherwise the place itself.
  const rec = selected?.rec ?? own;
  const title = selected?.rec.name ?? place.title;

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
    if (!el) return;
    const measure = () => setCardHeight(el.offsetHeight);
    measure();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`מפה סביב ${place.title}`}
      dir="rtl"
      className="fixed inset-0 z-[900] flex flex-col bg-surface text-foreground"
      data-place-map
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-border bg-surface px-2 pt-[env(safe-area-inset-top)]">
        <button
          ref={closeRef}
          type="button"
          onClick={onClose}
          aria-label="סגור מפה"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
          data-place-map-close
        >
          <X size={20} />
        </button>
        <div className="min-w-0 flex-1 py-2">
          <div className="truncate text-[15px] font-semibold">
            סביב <bdi>{place.title}</bdi>
          </div>
          <div className="truncate text-[12px] text-muted-foreground" aria-live="polite">
            {!recsLoaded ? (
              "טוען המלצות…"
            ) : items.length > 0 ? (
              `${items.length === 1 ? "המלצה שמורה אחת" : `${items.length} המלצות שמורות`} עד ${DAY_NEARBY_RECS_KM} ק״מ`
            ) : nearest ? (
              <>אין המלצות עד {DAY_NEARBY_RECS_KM} ק״מ. הקרובה: <bdi>{nearest.rec.name}</bdi>, {nearest.label}</>
            ) : (
              `אין המלצות שמורות עד ${DAY_NEARBY_RECS_KM} ק״מ`
            )}
          </div>
        </div>
      </header>

      {/* The credit stays visible above the card. */}
      <div
        className="relative min-h-0 flex-1 [&_.leaflet-bottom]:!bottom-[var(--place-card-h)]"
        style={{ ["--place-card-h" as string]: `${cardHeight}px` } as React.CSSProperties}
      >
        <ClientOnly fallback={<MapSkeleton />}>
          <Suspense fallback={<MapSkeleton />}>
            <StopFocusMap
              stop={place}
              stopName="המקום"
              recs={pins}
              radiusKm={DAY_NEARBY_RECS_KM}
              selectedId={selectedId}
              onSelect={setSelectedId}
              bottomPadding={cardHeight}
            />
          </Suspense>
        </ClientOnly>

        <div
          ref={cardRef}
          className="absolute inset-x-0 bottom-0 z-10 space-y-3 rounded-t-2xl border-t border-border bg-card p-3 pb-[max(12px,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(0,0,0,0.18)]"
          data-place-map-card
        >
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-semibold"><bdi>{title}</bdi></div>
              <div className="truncate text-[12px] text-muted-foreground">
                {selected ? (
                  <>{typeLabel(selected.rec.type)} · {fmtDistance(selected.km)} מ<bdi>{place.title}</bdi></>
                ) : own ? (
                  [typeLabel(own.type), own.city].filter(Boolean).join(" · ")
                ) : (
                  <bdi>{place.subtitle}</bdi>
                )}
                {rec?.status === "visited" && <span className="font-medium text-action-visited"> · ביקרנו ✓</span>}
              </div>
              {rec && <RecDescription key={rec.id} text={rec.notes} />}
            </div>
            {selected && (
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                aria-label="סגור כרטיס"
                className="-m-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground"
              >
                <X size={18} />
              </button>
            )}
          </div>
          <a
            href={navigationHref(
              selected
                ? { title, latitude: selected.point.lat, longitude: selected.point.lng }
                : { title, latitude: place.lat, longitude: place.lng },
            )}
            target="_blank"
            rel="noopener noreferrer"
            className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-[color:var(--accent)] px-3 text-[14px] font-semibold text-white"
          >
            <Navigation size={16} aria-hidden /> נווט
          </a>
        </div>
      </div>
    </div>
  );
}
