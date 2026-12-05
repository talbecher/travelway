import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ExternalLink, Plus, Navigation, Pencil, Trash2, List, Map as MapIcon, Download, CheckSquare, Square, X, MapPin, Star, Search, Compass, Sparkles, RotateCcw, ArrowRight, SlidersHorizontal, Locate } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useRecs, useHotels, useDays, useTrip, useRecSources, useDayEntriesGeo } from "@/hooks/use-trip";
import { DaySuggestionPicker } from "@/components/DaySuggestionPicker";
import { DiscoverSheet, useDiscoverAccess } from "@/components/discover/DiscoverSheet";
import { getActiveTripId } from "@/lib/constants";
import { haversine, fmtDistance, geoFailureKind } from "@/lib/geo";
import { hebDate, ils, daysBetween, todayLocal } from "@/lib/format";
import { todayCityLabel } from "@/lib/recs-map-view";
import { BottomSheet, BottomSheetFooter, useFormDirty } from "@/components/BottomSheet";
import { deleteConfirmOpts, showUndoToast, useConfirm, useEmptiedGuard } from "@/components/DataGuard";
import { diffPatch, emptiedFields, type Row } from "@/lib/edit-guard";
import { deleteWithUndo, RECOMMENDATION_DELETE, updateWithUndo } from "@/lib/undo-write";
import { MarkVisitedButton } from "@/components/MarkVisited";
import { EmptyState } from "@/components/EmptyState";
import { ClientOnly } from "@/components/ClientOnly";
import { MapSkeleton } from "@/components/MapSkeleton";
import { type RecType } from "@/lib/recommendations";
import { useAddRecToDay } from "@/hooks/use-add-rec-to-day";
import { syncHotelToItinerary, deleteHotelCascade } from "@/lib/hotels";
import { parseLatLngFromMapsUrl } from "@/lib/coords";
import { toast } from "sonner";
import { assertOnline } from "@/hooks/use-online";
import { z } from "zod";
import { PlacesSearch, type SelectedPlace } from "@/components/PlacesSearch";
import { PhotoUploader } from "@/components/PhotoUploader";
import { ImportFromMyMapsSheet } from "@/components/ImportFromMyMapsSheet";
import { ImportAISheet } from "@/components/ImportAISheet";
import { useActiveTripId } from "@/hooks/use-active-trip";
import { useAuth } from "@/hooks/use-auth";
import { useRecentDiscoverIds } from "@/lib/discover-recent";
import { matchNewRecommendation } from "@/lib/place-identity.functions";
import { businessMapsLink } from "@/lib/place-identity";
import { RecommendationBusiness, RecommendationIdentityReview } from "@/components/RecommendationBusiness";
import { resolveDayLocation, locationDistanceKm } from "@/lib/day-location";
import { collectRouteStops, routeDaysLabel, type RouteStopPoint } from "@/lib/nearby-route-stops";
import { navigationHref } from "@/lib/stop-navigation";
import { useServerFn } from "@tanstack/react-start";
import { MarkBookedSheet } from "@/components/MarkBookedSheet";
import { markRecommendationBooked, invalidateBookingQueries } from "@/lib/booking";
import { HotelForm, type Hotel } from "@/components/HotelForm";
import { bookingChip } from "@/lib/deadlines";
import { DateField } from "@/components/DateField";
import { RecDuplicateError, rethrowRecDuplicate, type ExistingRecRef } from "@/lib/rec-duplicate";

const RecsMap = lazy(() => import("@/components/RecsMap"));

const NEAR_FROM_HOME_KEY = "near-from-home";
/** Stable empty list while recommendations load, so memos/effects keyed on `recs` stay quiet. */
const NO_RECS: never[] = [];

/** Fixed map-screen shell for near mode: fills the space between app header and bottom nav, locks page scroll. */
function NearShell({ children }: { children: React.ReactNode }) {
  const [box, setBox] = useState<{ top: number; bottom: number }>({ top: 52, bottom: 64 });
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("near-lock");
    window.scrollTo(0, 0);
    const hdr = document.querySelector("header") as HTMLElement | null;
    const nav = document.querySelector("[data-bottom-nav]") as HTMLElement | null;
    const vv = window.visualViewport;
    const update = () => {
      const top = hdr ? hdr.offsetHeight : 52;
      const navH = nav ? nav.offsetHeight : 64;
      // Keyboard overlap from the visual viewport; take the max with the nav (never the sum).
      const kb = vv ? Math.max(0, window.innerHeight - (vv.height + vv.offsetTop)) : 0;
      setBox((b) => {
        const next = { top, bottom: Math.max(navH, kb) };
        return b.top === next.top && b.bottom === next.bottom ? b : next;
      });
    };
    update();
    const ro = new ResizeObserver(update);
    if (hdr) ro.observe(hdr);
    if (nav) ro.observe(nav);
    vv?.addEventListener("resize", update);
    vv?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      root.classList.remove("near-lock");
      ro.disconnect();
      vv?.removeEventListener("resize", update);
      vv?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      try { sessionStorage.removeItem(NEAR_FROM_HOME_KEY); } catch { /* ignore */ }
    };
  }, []);
  return (
    <div dir="rtl" role="region" aria-label="מה שמור לידי"
      className="fixed inset-x-0 z-20 mx-auto flex max-w-md flex-col bg-background"
      style={{ top: box.top, bottom: box.bottom }}>
      {children}
    </div>
  );
}

type Tab = "all" | "food" | "attractions" | "hotels";
const searchSchema = z.object({
  tab: z.enum(["all", "food", "attractions", "hotels"]).optional(),
  near: z.coerce.number().int().min(1).max(1).optional().catch(undefined),
});

export const Route = createFileRoute("/recommendations")({
  validateSearch: searchSchema,
  head: () => ({
    meta: [
      { title: "המלצות לטיול | TravelWay" },
      { name: "description", content: "שמירה, סינון וגילוי של מקומות ומלונות לטיול ב־TravelWay." },
      { property: "og:title", content: "המלצות לטיול | TravelWay" },
      { property: "og:description", content: "שמירה, סינון וגילוי של מקומות ומלונות לטיול ב־TravelWay." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Recs,
});

type Rec = {
  id: string; name: string; type: string; city: string | null; address: string | null;
  google_maps_url: string | null; status: string; rating: number | null; review: string | null;
  notes: string | null; latitude: number | string | null; longitude: number | string | null;
  provider_place_id?: string | null;
  provider?: string | null;
  photo_url?: string | null;
  google_rating?: number | string | null;
  google_rating_count?: number | null;
  created_at?: string;
  booking_deadline?: string | null;
  booking_time?: string | null;
  booking_url?: string | null;
  booking_note?: string | null;
  booking_status?: string | null;
};

const TAB_TYPE: Record<Exclude<Tab, "all" | "hotels">, RecType> = { food: "food", attractions: "attraction" };

const TYPE_KEYWORDS: Record<string, string> = {
  food: "אוכל food מסעדה",
  attraction: "אטרקציה attraction",
  hotel: "מלון לינה hotel",
};

const PAGE_SIZE = 40;

function matchesQuery(fields: Array<string | null | undefined>, q: string): boolean {
  const query = q.trim().toLowerCase();
  if (!query) return true;
  const hay = fields.filter(Boolean).join(" \n ").toLowerCase();
  const tokens = query.split(/\s+/).filter(Boolean);
  return tokens.every((t) => hay.includes(t));
}

function recMatchesQuery(r: Rec, q: string): boolean {
  return matchesQuery(
    [r.name, r.notes, r.review, r.city, r.address, TYPE_KEYWORDS[r.type]],
    q,
  );
}

function Recs() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>((search.tab as Tab | undefined) ?? "all");
  const [city, setCity] = useState<string>("all");
  const [source, setSource] = useState<string>("all");
  const { data: recSources } = useRecSources();
  const [view, setView] = useState<"list" | "map">("list");
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [aiImportOpen, setAiImportOpen] = useState(false);
  const aiTripId = useActiveTripId();
  const [editRec, setEditRec] = useState<Rec | null>(null);
  const [mapPickRec, setMapPickRec] = useState<Rec | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [discoverOpen, setDiscoverOpen] = useState(false);
  const [nestedOverlayOpen, setNestedOverlayOpen] = useState(false);
  const { data: recsData, isError: recsError, isLoading: recsLoading, refetch: refetchRecs, isFetching: recsFetching } = useRecs();
  const recs = recsData ?? NO_RECS;
  // Duplicate-place save: close the form and open the recommendation that is already saved.
  const showExistingRec = (ref: ExistingRecRef) => {
    setAddOpen(false);
    const rec = (recs as Rec[]).find((r) => r.id === ref.id);
    if (rec) { setEditRec(rec); return; }
    setEditRec(null); setTab("all"); setQ(ref.name);
  };
  const recsEmpty = tab !== "hotels" && !recsLoading && !recsError && recs.length === 0;
  const { data: trip } = useTrip();
  const { user } = useAuth();
  const activeTripId = useActiveTripId();
  const recentIdsAll = useRecentDiscoverIds(user?.id, activeTripId);
  const recentIds = useMemo(() => {
    const existing = new Set((recs as Rec[]).map((r) => r.id));
    return new Set(recentIdsAll.filter((id) => existing.has(id)));
  }, [recentIdsAll, recs]);
  const [recentOnly, setRecentOnly] = useState(false);
  useEffect(() => { if (recentIds.size === 0) setRecentOnly(false); }, [recentIds.size]);
  // Discover is on unless the flag explicitly turns it off, and only for pilot users.
  const discoverAllowed = useDiscoverAccess();
  const discoverEnabled =
    import.meta.env.VITE_DISCOVER_ENABLED !== "false" && discoverAllowed;

  useEffect(() => { if (search.tab) setTab(search.tab as Tab); }, [search.tab]);

  const typeFilter = (r: Rec): boolean => {
    if (tab === "all") return r.type === "food" || r.type === "attraction";
    if (tab === "food") return r.type === "food";
    if (tab === "attractions") return r.type === "attraction";
    return r.type === "hotel";
  };

  const cities = useMemo(() => {
    const set = new Set<string>();
    for (const r of recs as Rec[]) {
      if (typeFilter(r) && r.city) set.add(r.city);
    }
    return Array.from(set).sort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recs, tab]);

  useEffect(() => { setCity("all"); }, [tab]);
  useEffect(() => { setSource("all"); }, [activeTripId]);
  useEffect(() => {
    if (source !== "all" && recSources && !recSources.sources.some((s) => s.id === source)) setSource("all");
  }, [recSources, source]);
  const sourceMatch = (r: Rec): boolean =>
    source === "all" || (recSources?.byRec[r.id]?.includes(source) ?? false);
  useEffect(() => { if (tab === "hotels") setView("list"); }, [tab]);
  useEffect(() => { if (view === "map" || tab === "hotels") exitSelection(); /* eslint-disable-next-line */ }, [view, tab]);

  function exitSelection() {
    setSelectionMode(false);
    setSelectedIds(new Set());
  }

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const visibleIds = useMemo(() => {
    if (tab === "hotels") return [] as string[];
    return (recs as Rec[])
      .filter(typeFilter)
      .filter((r) => city === "all" || r.city === city)
      .filter((r) => recMatchesQuery(r, q))
      .filter(sourceMatch)
      .map((r) => r.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recs, tab, city, q, source, recSources]);

  const selectAllVisible = () => setSelectedIds(new Set(visibleIds));

  const refreshAfterRecDelete = () => {
    qc.invalidateQueries({ queryKey: ["recs"] });
    qc.invalidateQueries({ queryKey: ["rec-sources"] });
    qc.invalidateQueries({ queryKey: ["linked-recs"] });
    qc.invalidateQueries({ queryKey: ["day-entries"] });
    qc.invalidateQueries({ queryKey: ["documents"] });
    qc.invalidateQueries({ queryKey: ["expenses"] });
  };
  const bulkDelete = useMutation({
    mutationFn: async () => {
      const ids = Array.from(selectedIds);
      if (ids.length === 0) return null;
      // Same exact undo as a single delete: rows, sources and links come back.
      const { undo } = await deleteWithUndo("recommendations", ids, RECOMMENDATION_DELETE);
      return { n: ids.length, undo };
    },
    onSuccess: (r) => {
      refreshAfterRecDelete();
      if (r) showUndoToast(`נמחקו ${r.n} המלצות`, r.undo, { onUndone: refreshAfterRecDelete, undoneMessage: "שוחזר" });
      exitSelection();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [userPos, setUserPos] = useState<{ lat: number; lng: number } | null>(null);

  // "Near me" mode (entered from the home card with ?near=1).
  const nearMode = !!search.near;
  const [nearRadius, setNearRadius] = useState<500 | 1000 | 3000 | 5000>(1000);
  // Near mode also shows itinerary stops (all days of the active version, any time).
  const { data: routeDays = [] } = useDays();
  // Today's city (active trip only): focuses the map on it when there is no position.
  const todayCity = useMemo(() => todayCityLabel(routeDays, todayLocal()), [routeDays]);
  const { data: routeEntries } = useDayEntriesGeo(nearMode);
  const routeStops = useMemo(
    () => (nearMode && routeEntries ? collectRouteStops(routeEntries, routeDays, recs as Rec[]) : null),
    [nearMode, routeEntries, routeDays, recs],
  );
  const [stopPick, setStopPick] = useState<RouteStopPoint | null>(null);
  const [nearStatus, setNearStatus] = useState<"locating" | "ok" | "denied" | "unavailable">("locating");
  // A position request is in flight (first locate, retry or refresh): taps while busy are ignored.
  const [nearLocating, setNearLocating] = useState(false);
  const nearLocatingRef = useRef(false);
  // Bumped when near mode starts or ends, so a late answer from an older request is dropped.
  const nearGenRef = useRef(0);
  /**
   * Ask for the position once. "first" may reuse a recent fix (as before); "retry" and "refresh"
   * ask for a fresh one. "refresh" keeps the current map while asking and, on failure, keeps the
   * last position (with a toast) instead of replacing the map with an error.
   */
  const locateNear = (mode: "first" | "retry" | "refresh") => {
    const refresh = mode === "refresh";
    if (nearLocatingRef.current) return;
    if (typeof navigator === "undefined" || !navigator.geolocation) { setNearStatus("unavailable"); return; }
    const gen = nearGenRef.current;
    nearLocatingRef.current = true;
    setNearLocating(true);
    if (!refresh) setNearStatus("locating");
    const done = () => { nearLocatingRef.current = false; setNearLocating(false); };
    navigator.geolocation.getCurrentPosition(
      (p) => {
        if (gen !== nearGenRef.current) return;
        done();
        const point = resolveDayLocation({ latitude: p.coords.latitude, longitude: p.coords.longitude });
        if (point) { setUserPos(point); setNearStatus("ok"); }
        else if (refresh) toast.error("לא הצלחנו לרענן את המיקום");
        else setNearStatus("unavailable");
      },
      (err) => {
        if (gen !== nearGenRef.current) return;
        done();
        const kind = geoFailureKind(err);
        if (refresh) toast.error(kind === "denied" ? "אין הרשאת מיקום. אפשר לאשר אותה בהגדרות." : "לא הצלחנו לרענן את המיקום");
        else setNearStatus(kind);
      },
      { timeout: 10000, maximumAge: mode === "first" ? 60_000 : 0 },
    );
  };
  // Drops any answer still on its way and frees the "one request at a time" guard.
  const cancelNearLocate = () => { nearGenRef.current++; nearLocatingRef.current = false; };
  useEffect(() => {
    if (!nearMode) return;
    setTab("all"); setCity("all"); setSource("all"); setQ(""); setRecentOnly(false);
    setView("map"); setNearRadius(1000); setNearStatus("locating"); setUserPos(null);
    cancelNearLocate();
    setNearLocating(false);
    locateNear("first");
    return cancelNearLocate;
  }, [nearMode]);
  // Recommendations failed and nothing was loaded before (a failed refetch keeps showing old data).
  const nearRecsFailed = recsError && recsData === undefined;
  const exitNear = () => {
    setNearRadius(1000);
    navigate({ to: "/recommendations", search: {}, replace: true });
  };

  const mapPins = useMemo(() => {
    if (view !== "map") return [];
    if (nearMode && (nearStatus !== "ok" || !userPos)) return [];
    const maxKm = nearRadius / 1000;
    const recPins = (recs as Rec[])
      .flatMap((r) => { const point = resolveDayLocation(r); return point ? [{ ...r, latitude: point.lat, longitude: point.lng }] : []; })
      .filter((r) => {
        if (!nearMode || !userPos) return true;
        const distance = locationDistanceKm({ latitude: userPos.lat, longitude: userPos.lng }, r);
        return distance != null && distance <= maxKm;
      })
      .filter(typeFilter)
      .filter((r) => city === "all" || r.city === city)
      .filter((r) => recMatchesQuery(r, q))
      .filter(sourceMatch)
      .map((r) => ({
        id: r.id,
        lat: Number(r.latitude),
        lng: Number(r.longitude),
        type: r.type,
        name: r.name,
        city: r.city,
        address: r.address,
        status: r.status,
        rating: r.rating,
        google_maps_url: r.google_maps_url,
        notes: r.notes,
        photo_url: r.photo_url ?? null,
        routeLabel: nearMode && routeStops?.recDays.has(r.id) ? routeDaysLabel(routeStops.recDays.get(r.id)!) : null,
      }));
    // Route stops have no category/city/source, so they show only without those filters; same radius rule.
    if (!nearMode || !userPos || !routeStops || tab !== "all" || city !== "all" || source !== "all") return recPins;
    const stopPins = routeStops.stops
      .filter((st) => {
        const distance = locationDistanceKm({ latitude: userPos.lat, longitude: userPos.lng }, { latitude: st.point.lat, longitude: st.point.lng });
        return distance != null && distance <= maxKm && matchesQuery([st.title], q);
      })
      .map((st) => ({
        id: st.id,
        lat: st.point.lat,
        lng: st.point.lng,
        type: "stop",
        name: st.title,
        city: null,
        address: null,
        status: "",
        rating: null,
        google_maps_url: null,
        routeLabel: routeDaysLabel(st.dayNumbers),
      }));
    return [...recPins, ...stopPins];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recs, tab, city, q, view, source, recSources, nearMode, nearStatus, userPos, nearRadius, routeStops]);

  useEffect(() => {
    if (nearMode || view !== "map" || !navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (p) => setUserPos(resolveDayLocation({ latitude: p.coords.latitude, longitude: p.coords.longitude })),
      () => {},
      { timeout: 5000, maximumAge: 60_000 },
    );
  }, [view, nearMode]);

  const defaultFormType: RecType = tab === "food" ? "food" : tab === "hotels" ? "hotel" : "attraction";
  const listType: "food" | "attraction" | "all" =
    tab === "food" ? "food" : tab === "attractions" ? "attraction" : "all";

  const selectableInList = tab !== "hotels" && view === "list";
  const hasActiveFilters = q.trim().length > 0 || city !== "all" || source !== "all" || recentOnly || (tab !== "all" && tab !== "hotels");

  const resetFilters = () => {
    setQ("");
    setCity("all");
    setSource("all");
    setRecentOnly(false);
    if (tab !== "hotels") setTab("all");
  };

  const mainOverlayOpen = discoverOpen || addOpen || importOpen || aiImportOpen || !!editRec || !!mapPickRec || !!stopPick || nestedOverlayOpen;

  const [nearFiltersOpen, setNearFiltersOpen] = useState(false);
  const nearExtraActive = city !== "all" || source !== "all";
  useEffect(() => { if (!nearMode) setNearFiltersOpen(false); }, [nearMode]);
  // Close the place card if its pin leaves the near results (radius/filter change).
  useEffect(() => {
    if (nearMode && nearStatus === "ok" && mapPickRec && !mapPins.some((p) => p.id === mapPickRec.id)) setMapPickRec(null);
    if (stopPick && (!nearMode || (nearStatus === "ok" && !mapPins.some((p) => p.id === stopPick.id)))) setStopPick(null);
  }, [nearMode, nearStatus, mapPins, mapPickRec, stopPick]);
  const goBackNear = () => {
    let fromHome = false;
    try { fromHome = sessionStorage.getItem(NEAR_FROM_HOME_KEY) === "1"; sessionStorage.removeItem(NEAR_FROM_HOME_KEY); } catch { /* ignore */ }
    if (fromHome && window.history.length > 1) window.history.back();
    else navigate({ to: "/" });
  };

  return (
    <div className="-mx-4 -mt-2 min-h-full bg-background px-4 pb-4 pt-5" dir="rtl">
      <div className="space-y-4">
        {nearMode && (
          <NearShell>
            <div className="shrink-0 space-y-2 px-3 pb-2 pt-2">
              <div className="flex items-center gap-2">
                <button type="button" onClick={goBackNear} aria-label="חזרה"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-card text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <ArrowRight size={18} />
                </button>
                <h1 className="min-w-0 flex-1 truncate text-lg font-bold text-foreground">מה שמור לידי?</h1>
                <button type="button" onClick={() => setNearFiltersOpen(true)}
                  aria-label={nearExtraActive ? "מסננים נוספים (פעילים)" : "מסננים נוספים"}
                  className="relative inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <SlidersHorizontal size={16} /> מסננים
                  {nearExtraActive && <span aria-hidden className="absolute -top-1 -left-1 h-3 w-3 rounded-full border-2 border-background bg-primary" />}
                </button>
              </div>
              <div className="relative">
                <Search size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="חפש בשם או בתיאור" dir="rtl" aria-label="חיפוש"
                  className="h-11 w-full rounded-xl border border-input bg-card pr-10 pl-11 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-ring/20" />
                {q && (
                  <button type="button" aria-label="נקה חיפוש" onClick={() => setQ("")}
                    className="absolute left-0.5 top-1/2 flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <X size={16} />
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1 rounded-xl bg-muted p-1" aria-label="קטגוריה">
                <TabBtn active={tab === "all"} onClick={() => setTab("all")}>הכל</TabBtn>
                <TabBtn active={tab === "food"} onClick={() => setTab("food")}>אוכל</TabBtn>
                <TabBtn active={tab === "attractions"} onClick={() => setTab("attractions")}>אטרקציות</TabBtn>
              </div>
              <div className="grid grid-cols-4 gap-1 rounded-xl bg-muted p-1" role="group" aria-label="רדיוס">
                {([500, 1000, 3000, 5000] as const).map((r) => (
                  <button key={r} type="button" onClick={() => setNearRadius(r)} aria-pressed={nearRadius === r}
                    className={`min-h-11 min-w-0 whitespace-nowrap rounded-lg px-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${nearRadius === r ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}>
                    {r === 500 ? "500 מ׳" : `${r / 1000} ק״מ`}
                  </button>
                ))}
              </div>
              {nearStatus === "ok" && (
                <div className="flex min-w-0 items-center justify-between gap-2">
                  <p className="min-w-0 truncate text-xs text-muted-foreground" aria-live="polite">
                    {recsLoading ? "טוען מקומות שמורים…" : nearRecsFailed ? "המקומות השמורים לא נטענו" : `${mapPins.length} מקומות · מרחק אווירי`}
                  </p>
                  <button type="button" onClick={() => locateNear("refresh")} disabled={nearLocating} aria-busy={nearLocating}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl px-2 text-xs font-medium text-accent disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <Locate size={14} className={nearLocating ? "animate-pulse" : ""} /> {nearLocating ? "מאתר…" : "רענן מיקום"}
                  </button>
                </div>
              )}
            </div>
            <div className="relative min-h-0 flex-1 overflow-hidden">
              {nearStatus !== "ok" ? (
                <div className="m-3 space-y-3 rounded-xl border border-border bg-card p-6 text-center" role="status">
                  {nearStatus === "locating" ? (
                    <p className="text-sm text-muted-foreground">מאתרים את המיקום שלך…</p>
                  ) : (
                    <>
                      {nearStatus === "denied" ? (
                        <>
                          <p className="text-sm text-foreground">אין הרשאת מיקום לאתר.</p>
                          <p className="text-xs text-muted-foreground">כדי לראות מה קרוב, אשרו גישה למיקום בהגדרות הדפדפן או הטלפון, ואז נסו שוב.</p>
                        </>
                      ) : (
                        <p className="text-sm text-foreground">לא הצלחנו לאתר את המיקום כרגע. נסו שוב בעוד רגע.</p>
                      )}
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button type="button" onClick={() => locateNear("retry")} disabled={nearLocating}
                          className="min-h-11 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          נסו שוב
                        </button>
                        <button type="button" onClick={exitNear}
                          className="min-h-11 rounded-xl border border-border px-4 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          למפת ההמלצות הרגילה
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <>
                  <ClientOnly fallback={<MapSkeleton />}>
                    <Suspense fallback={<MapSkeleton />}>
                      <RecsMap
                        pins={mapPins}
                        userPos={userPos}
                        radiusM={nearRadius}
                        focusMode="radius"
                        onAddToDay={(id: string) => {
                          const stop = id.startsWith("stop:") ? routeStops?.stops.find((st) => st.id === id) : undefined;
                          if (stop) { setStopPick(stop); return; }
                          const found = (recs as Rec[]).find((r) => r.id === id);
                          if (found) setMapPickRec(found);
                        }}
                      />
                    </Suspense>
                  </ClientOnly>
                  {(recsLoading || nearRecsFailed) && (
                    <div className="absolute inset-x-3 top-3 z-[600] space-y-2 rounded-xl border border-border bg-card p-4 text-center shadow-lg" role="status">
                      {recsLoading ? (
                        <p className="text-sm text-muted-foreground">טוען מקומות שמורים…</p>
                      ) : (
                        <>
                          <p className="text-sm text-foreground">לא הצלחנו לטעון את המקומות השמורים.</p>
                          <button type="button" onClick={() => void refetchRecs()} disabled={recsFetching}
                            className="min-h-11 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                            {recsFetching ? "טוען…" : "נסו שוב"}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                  {!recsLoading && !nearRecsFailed && mapPins.length === 0 && (
                    <div className="absolute inset-x-3 top-3 z-[600] space-y-2 rounded-xl border border-border bg-card p-4 text-center shadow-lg" role="status">
                      <p className="text-sm text-foreground">
                        אין מקומות שמורים בטווח {nearRadius === 500 ? "500 מ׳" : `${nearRadius / 1000} ק״מ`}{hasActiveFilters ? " עם המסננים שנבחרו" : ""}.
                      </p>
                      {nearRadius < 5000 ? (
                        <button type="button" onClick={() => setNearRadius(nearRadius === 500 ? 1000 : nearRadius === 1000 ? 3000 : 5000)}
                          className="min-h-11 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          הרחב ל־{nearRadius === 500 ? "1 ק״מ" : nearRadius === 1000 ? "3 ק״מ" : "5 ק״מ"}
                        </button>
                      ) : (
                        <button type="button" onClick={exitNear}
                          className="min-h-11 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          למפת ההמלצות הרגילה
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </NearShell>
        )}
        {nearMode && (
          <BottomSheet open={nearFiltersOpen} onOpenChange={setNearFiltersOpen} title="מסננים נוספים">
            <div className="space-y-3 pb-2">
              {cities.length > 0 && (
                <select value={city} onChange={(e) => setCity(e.target.value)} aria-label="סינון לפי עיר"
                  className="min-h-11 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-ring/20">
                  <option value="all">כל הערים</option>
                  {cities.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              )}
              {(recSources?.sources.length ?? 0) > 0 && (
                <select value={source} onChange={(e) => setSource(e.target.value)} aria-label="סינון לפי מקור"
                  className="min-h-11 w-full rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-ring/20">
                  <option value="all">כל המקורות</option>
                  {recSources!.sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              )}
              {cities.length === 0 && (recSources?.sources.length ?? 0) === 0 && (
                <p className="text-sm text-muted-foreground">אין מסננים נוספים לטיול הזה.</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {nearExtraActive && (
                  <button type="button" onClick={() => { setCity("all"); setSource("all"); }}
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <RotateCcw size={14} /> נקה מסננים נוספים
                  </button>
                )}
                <button type="button" onClick={() => { setNearFiltersOpen(false); exitNear(); }}
                  className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  למפת ההמלצות הרגילה
                </button>
              </div>
            </div>
          </BottomSheet>
        )}
        {!nearMode && (<>
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0 pt-0.5">
            <h1 className="text-2xl font-bold leading-tight text-foreground">המלצות</h1>
            <p className="mt-1 text-sm text-muted-foreground">המקומות ששמרת לטיול</p>
          </div>
          {selectableInList && (
            selectionMode ? (
              <button onClick={exitSelection} aria-label="בטל בחירה"
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <X size={16} /> בטל
              </button>
            ) : (
              <button onClick={() => setSelectionMode(true)} aria-label="בחירה מרובה"
                className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <CheckSquare size={16} /> בחירה
              </button>
            )
          )}
        </header>

        {!selectionMode && (
          <div className="flex items-stretch gap-2">
            {discoverEnabled && !recsEmpty && (
              <button onClick={() => setDiscoverOpen(true)} aria-label="Discover — גילוי מקומות"
                className="inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border border-accent/25 bg-accent/10 px-3 text-sm font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Compass size={17} /> Discover
              </button>
            )}
            {!recsEmpty && (
              <button type="button" onClick={() => setAiImportOpen(true)}
                className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-border bg-card px-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Sparkles size={16} className="shrink-0" /> ייבוא AI
              </button>
            )}
          {tab !== "hotels" && !selectionMode && !nearMode && (
            <div className="flex shrink-0 gap-1 rounded-xl bg-muted p-1" aria-label="בחירת תצוגה">
              <button onClick={() => setView("list")} aria-label="תצוגת רשימה"
                aria-pressed={view === "list"}
                className={`flex min-h-11 min-w-11 items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${view === "list" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}>
                <List size={18} />
              </button>
              <button onClick={() => setView("map")} aria-label="תצוגת מפה"
                aria-pressed={view === "map"}
                className={`flex min-h-11 min-w-11 items-center justify-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${view === "map" ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}>
                <MapIcon size={18} />
              </button>
            </div>
          )}
          </div>
        )}

        <section className="space-y-3" aria-label="סינון המלצות">
          <div className="relative">
            <Search size={18} className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="חיפוש לפי שם, עיר או סוג"
              dir="rtl"
              className="h-12 w-full rounded-xl border border-input bg-card pr-11 pl-11 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-ring/20"
            />
            {q && (
              <button
                type="button"
                aria-label="נקה חיפוש"
                onClick={() => setQ("")}
                className="absolute left-1.5 top-1/2 flex min-h-11 min-w-11 -translate-y-1/2 items-center justify-center rounded-lg text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X size={16} />
              </button>
            )}
          </div>

          <div className="grid grid-cols-4 gap-1 rounded-xl bg-muted p-1">
            <TabBtn active={tab === "all"} onClick={() => setTab("all")}>הכל</TabBtn>
            <TabBtn active={tab === "food"} onClick={() => setTab("food")}>אוכל</TabBtn>
            <TabBtn active={tab === "attractions"} onClick={() => setTab("attractions")}>אטרקציות</TabBtn>
            <TabBtn active={tab === "hotels"} onClick={() => setTab("hotels")}>מלונות</TabBtn>
          </div>

          {(tab !== "hotels" && (cities.length > 0 || recentIds.size > 0 || (recSources?.sources.length ?? 0) > 0 || hasActiveFilters)) && (
            <div className="flex flex-wrap items-center gap-2">
              {cities.length > 0 && (
                <label className="relative min-w-0 flex-1">
                  <span className="sr-only">סינון לפי עיר</span>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    aria-label="סינון לפי עיר"
                    className="min-h-11 w-full appearance-none rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-ring/20"
                  >
                    <option value="all">כל הערים</option>
                    {cities.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </label>
              )}
              {(recSources?.sources.length ?? 0) > 0 && (
                <label className="relative min-w-0 flex-1">
                  <span className="sr-only">סינון לפי מקור</span>
                  <select
                    value={source}
                    onChange={(e) => setSource(e.target.value)}
                    aria-label="סינון לפי מקור"
                    className="min-h-11 w-full appearance-none rounded-xl border border-border bg-card px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-ring/20"
                  >
                    <option value="all">כל המקורות</option>
                    {recSources!.sources.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </label>
              )}
              {recentIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setRecentOnly((v) => !v)}
                  aria-pressed={recentOnly}
                  className={`min-h-11 rounded-xl border px-3 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${recentOnly ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-muted-foreground"}`}
                >
                  נשמרו מ־Discover ({recentIds.size})
                </button>
              )}
              {hasActiveFilters && (
                <button type="button" onClick={resetFilters}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-xs font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <RotateCcw size={14} /> איפוס
                </button>
              )}
            </div>
          )}
        </section>

        <RecommendationIdentityReview key={getActiveTripId()} tripId={getActiveTripId()} />

        {tab === "hotels" ? (
          <HotelsList
            onEdit={setEditRec}
            query={q}
            onResetFilters={resetFilters}
            onAdd={() => setAddOpen(true)}
            onOverlayOpenChange={setNestedOverlayOpen}
          />
        ) : recsError ? (
          <EmptyState variant="recs" title="לא הצלחנו לטעון את ההמלצות" hint="כדאי לנסות שוב בעוד רגע" />
        ) : view === "map" ? (
          <div className="space-y-2">
          {nearMode && (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-border bg-card p-2" role="region" aria-label="מצב קרוב אליי">
              <span className="inline-flex items-center gap-1 text-sm font-semibold text-foreground">
                <Navigation size={15} className="text-accent" /> קרוב אליי
              </span>
              <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1" aria-label="רדיוס">
                {([500, 1000, 3000, 5000] as const).map((r) => (
                  <button key={r} type="button" onClick={() => setNearRadius(r)} aria-pressed={nearRadius === r}
                    className={`min-h-9 flex-1 justify-center whitespace-nowrap rounded-md px-2 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${nearRadius === r ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"}`}>
                    {r === 500 ? "500 מ׳" : `${r / 1000} ק״מ`}
                  </button>
                ))}
              </div>
              {nearStatus === "ok" && (
                <span className="text-xs text-muted-foreground">{mapPins.length} מקומות · מרחק אווירי</span>
              )}
              <button type="button" onClick={exitNear}
                className="ms-auto inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-medium text-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <X size={14} /> יציאה
              </button>
            </div>
          )}
          {nearMode && nearStatus !== "ok" ? (
            <div className="rounded-xl border border-border bg-card p-6 text-center space-y-3" role="status">
              {nearStatus === "locating" ? (
                <p className="text-sm text-muted-foreground">מאתרים את המיקום שלך…</p>
              ) : (
                <>
                  <p className="text-sm text-foreground">אין גישה למיקום, או שהמיקום לא זמין כרגע.</p>
                  <button type="button" onClick={exitNear}
                    className="min-h-11 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    למפת ההמלצות הרגילה
                  </button>
                </>
              )}
            </div>
          ) : (
          <div className="relative -mx-4 overflow-hidden" style={{ height: "calc(100vh - 180px)" }}>
          <ClientOnly fallback={<MapSkeleton />}>
            <Suspense fallback={<MapSkeleton />}>
              <RecsMap
                pins={mapPins}
                userPos={userPos}
                todayCity={todayCity}
                onAddToDay={(id: string) => {
                  const found = (recs as Rec[]).find((r) => r.id === id);
                  if (found) setMapPickRec(found);
                }}
              />
            </Suspense>
          </ClientOnly>
          {nearMode && mapPins.length === 0 && (
            <div className="absolute inset-x-4 top-16 z-[600] rounded-xl border border-border bg-card p-4 text-center shadow-lg space-y-2" role="status">
              <p className="text-sm text-foreground">
                אין מקומות שמורים בטווח {nearRadius === 500 ? "500 מ׳" : `${nearRadius / 1000} ק״מ`}{hasActiveFilters ? " עם המסננים שנבחרו" : ""}.
              </p>
              {nearRadius < 5000 ? (
                <button type="button" onClick={() => setNearRadius(nearRadius === 500 ? 1000 : nearRadius === 1000 ? 3000 : 5000)}
                  className="min-h-11 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  הרחב ל־{nearRadius === 500 ? "1 ק״מ" : nearRadius === 1000 ? "3 ק״מ" : "5 ק״מ"}
                </button>
              ) : (
                <button type="button" onClick={exitNear}
                  className="min-h-11 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  למפת ההמלצות הרגילה
                </button>
              )}
            </div>
          )}
          </div>
          )}
          </div>
        ) : (
          <PlacesList
            type={listType}
            cityFilter={city}
            query={q}
            onEdit={setEditRec}
            selectionMode={selectionMode}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelect}
            recentIds={recentIds}
            recentOnly={recentOnly}
            sourceFilter={source}
            onResetFilters={resetFilters}
            onAdd={() => setAddOpen(true)}
            discoverEnabled={discoverEnabled}
            onDiscover={() => setDiscoverOpen(true)}
            onImportMap={() => setImportOpen(true)}
            onImportAI={() => setAiImportOpen(true)}
            onOverlayOpenChange={setNestedOverlayOpen}
          />
        )}

        {!selectionMode && view === "list" && !recsEmpty && (
          <section className="space-y-2 border-t border-border pt-4" aria-label="הוספה וייבוא">
            <div className="grid grid-cols-2 gap-2">
              <button onClick={() => setImportOpen(true)} aria-label="ייבוא ממפה"
                className="inline-flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-xl border border-border bg-card px-2 text-center text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Download size={17} className="shrink-0" /> <span className="break-words">ייבוא ממפה</span>
              </button>
              <button onClick={() => setAiImportOpen(true)} aria-label="ייבוא מ-AI"
                className="inline-flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-xl border border-border bg-card px-2 text-center text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <Sparkles size={17} className="shrink-0" /> <span className="break-words">ייבוא מ־AI</span>
              </button>
            </div>
          </section>
        )}

        {!selectionMode && !mainOverlayOpen && (
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            aria-label={tab === "hotels" ? "הוספת מלון" : "הוספת המלצה"}
            className="fixed bottom-[calc(76px+env(safe-area-inset-bottom))] left-[max(16px,calc((100vw-448px)/2))] z-40 flex h-14 w-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <Plus size={24} />
          </button>
        )}
        </>)}

      {!nearMode && selectionMode && (
        <div className="fixed inset-x-0 bottom-[calc(70px+env(safe-area-inset-bottom))] z-40 px-4">
          <div className="mx-auto flex max-w-[720px] items-center gap-2 rounded-xl border border-border bg-card px-3 py-2 shadow-lg">
            <span className="text-sm font-medium">נבחרו {selectedIds.size}</span>
            <button onClick={selectAllVisible} className="text-xs text-[color:var(--accent)] min-h-0 h-auto p-0">בחר הכל</button>
            <div className="flex-1" />
            <button onClick={exitSelection} className="text-xs text-muted-foreground min-h-0 h-8 px-2">בטל</button>
            <button
              onClick={() => {
                if (selectedIds.size === 0) return;
                if (confirm(`למחוק ${selectedIds.size} המלצות?`)) bulkDelete.mutate();
              }}
              disabled={selectedIds.size === 0 || bulkDelete.isPending}
              className="flex h-9 min-h-0 items-center gap-1 rounded-lg bg-destructive px-3 text-xs text-destructive-foreground disabled:opacity-40"
            >
              <Trash2 size={12} /> מחק
            </button>
          </div>
        </div>
      )}

      <ImportFromMyMapsSheet open={importOpen} onOpenChange={setImportOpen} />

      {discoverEnabled && (
        <DiscoverSheet
          open={discoverOpen}
          onOpenChange={setDiscoverOpen}
          defaultCity={city !== "all" ? city : null}
        />
      )}

      <ImportAISheet
        open={aiImportOpen}
        onOpenChange={setAiImportOpen}
        tripId={aiTripId}
        mode="recs"
        days={[]}
        existingRecNames={recs.map((r) => r.name)}
      />

      <BottomSheet open={addOpen} onOpenChange={setAddOpen} title={tab === "hotels" ? "הוסף מלון" : "הוסף המלצה"} repositionInputs={false}>
        <RecForm defaultType={defaultFormType} onDone={() => setAddOpen(false)} onShowExisting={showExistingRec} />
      </BottomSheet>

      <BottomSheet open={!!editRec} onOpenChange={(o) => !o && setEditRec(null)} title="ערוך המלצה" repositionInputs={false}>
        {editRec && <RecForm key={editRec.id} defaultType={editRec.type as RecType} existing={editRec} onDone={() => setEditRec(null)} onShowExisting={showExistingRec} />}
      </BottomSheet>

      <BottomSheet open={!!mapPickRec} onOpenChange={(o) => !o && setMapPickRec(null)} title={mapPickRec?.name}>
        {mapPickRec && <MapPickCard rec={mapPickRec} onDone={() => setMapPickRec(null)} />}
      </BottomSheet>

      <BottomSheet open={!!stopPick} onOpenChange={(o) => !o && setStopPick(null)} title={stopPick?.title}>
        {stopPick && <RouteStopCard stop={stopPick} days={routeDays} onDone={() => setStopPick(null)} />}
      </BottomSheet>
      </div>
    </div>
  );
}


function recNavHref(rec: Rec) {
  return (rec.provider_place_id ? businessMapsLink(rec.provider_place_id, rec.name) : null) ?? rec.google_maps_url ?? null;
}

function MapPickCard({ rec, onDone }: { rec: Rec; onDone: () => void }) {
  const { data: liveRecs } = useRecs();
  const current = liveRecs?.find((r) => r.id === rec.id) ?? rec;
  const navHref = recNavHref(current);
  const qc = useQueryClient();
  const { data: days = [] } = useDays();
  const [dayPickerOpen, setDayPickerOpen] = useState(false);
  const typeChipColor = current.type === "food" ? "var(--accent-2)" : current.type === "hotel" ? "var(--accent-3)" : "var(--accent)";
  const typeLabel = current.type === "food" ? "אוכל" : current.type === "hotel" ? "לינה" : "אטרקציה";
  const mapAddingRef = useRef(false);
  const addRecToDay = useAddRecToDay();
  const addToDay = useMutation({
    mutationFn: async ({ dayId, time }: { dayId: string; time: string | null }) => addRecToDay.add(current, dayId, time),
    onSettled: () => { mapAddingRef.current = false; },
    onSuccess: (res) => {
      addRecToDay.announce(res);
      setDayPickerOpen(false);
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  return (
    <div className="pt-1 pb-2 space-y-3">
      <div className="flex items-center gap-2">
        <span className="text-[10px] px-2 py-0.5 rounded-full"
          style={{ background: `color-mix(in oklab, ${typeChipColor} 20%, transparent)`, color: typeChipColor }}>{typeLabel}</span>
        {current.city && <span className="text-xs text-muted-foreground" dir="ltr">{current.city}{current.address ? ` · ${current.address}` : ""}</span>}
      </div>
      {current.notes && <div className="text-sm text-muted-foreground whitespace-pre-line">{current.notes}</div>}
      <RecommendationBusiness id={current.id} placeId={current.provider_place_id} name={current.name} tripId={getActiveTripId()} onPhoto={() => {}} />
      <div className="flex gap-2">
        {navHref && (
          <a href={navHref} target="_blank" rel="noreferrer"
            className="flex-1 min-h-11 rounded-md border border-border flex items-center justify-center gap-1 text-sm">
            <Navigation size={14} /> ניווט
          </a>
        )}
        <MarkVisitedButton recId={current.id}
          className="flex-1 min-h-11 rounded-md border border-border flex items-center justify-center gap-1 text-sm" />
        <button onClick={() => setDayPickerOpen(true)}
          className="flex-1 min-h-11 rounded-md bg-[color:var(--accent)] text-white text-sm">
          + הוסף ליום
        </button>
      </div>
      <BottomSheet open={dayPickerOpen} onOpenChange={setDayPickerOpen} title={`הוסף את ${current.name} ליום`}>
        <DaySuggestionPicker rec={current} days={days} disabled={addToDay.isPending}
          onOpenDay={() => { setDayPickerOpen(false); onDone(); }}
          onPick={(dayId, time) => {
            if (mapAddingRef.current) return;
            mapAddingRef.current = true;
            addToDay.mutate({ dayId, time });
          }} />
      </BottomSheet>
    </div>
  );
}

function TabBtn({ active, children, onClick }: { active: boolean; children: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick}
      aria-pressed={active}
      className={`min-h-11 min-w-0 rounded-lg px-1 text-xs sm:text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "bg-card font-medium text-foreground shadow-sm" : "text-muted-foreground"}`}>
      {children}
    </button>
  );
}

function PlacesList({
  type, cityFilter, query, onEdit, selectionMode, selectedIds, onToggleSelect,
  recentIds, recentOnly, sourceFilter, onResetFilters, onAdd, discoverEnabled, onDiscover, onImportMap, onImportAI, onOverlayOpenChange,
}: {
  type: "food" | "attraction" | "all";
  cityFilter: string;
  query: string;
  onEdit: (r: Rec) => void;
  selectionMode: boolean;
  selectedIds: Set<string>;
  onToggleSelect: (id: string) => void;
  recentIds: Set<string>;
  recentOnly: boolean;
  sourceFilter: string;
  onResetFilters: () => void;
  onAdd: () => void;
  discoverEnabled: boolean;
  onDiscover: () => void;
  onImportMap: () => void;
  onImportAI: () => void;
  onOverlayOpenChange: (open: boolean) => void;
}) {
  const { data: recs = [], isLoading } = useRecs();
  const { data: recSources } = useRecSources();
  const sourceNames = useMemo(
    () => new Map((recSources?.sources ?? []).map((s) => [s.id, s.name] as const)),
    [recSources],
  );
  const [pos, setPos] = useState<{ lat: number; lon: number } | null>(null);
  const qc = useQueryClient();
  const tripId = useActiveTripId();
  const { data: days = [] } = useDays();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [dayPickerRec, setDayPickerRec] = useState<Rec | null>(null);

  // Reset visible window only when the result set definition changes (not on refetch/status change).
  useEffect(() => { setLimit(PAGE_SIZE); }, [type, cityFilter, query, recentOnly, sourceFilter, tripId]);

  const closeDayPicker = () => { setDayPickerRec(null); onOverlayOpenChange(false); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (dayPickerRec) closeDayPicker(); }, [tripId]);

  const addingRef = useRef(false);
  const addRecToDay = useAddRecToDay();
  const addToDay = useMutation({
    mutationFn: async ({ rec, dayId, time }: { rec: Rec; dayId: string; time: string | null }) => addRecToDay.add(rec, dayId, time),
    onSettled: () => { addingRef.current = false; },
    onSuccess: (res) => {
      addRecToDay.announce(res);
      closeDayPicker();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  useEffect(() => {
    if (!navigator.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (p) => { const point = resolveDayLocation({ latitude: p.coords.latitude, longitude: p.coords.longitude }); setPos(point ? { lat: point.lat, lon: point.lng } : null); },
      () => {},
      { timeout: 5000, maximumAge: 60_000 },
    );
  }, []);

  const list = useMemo(() => {
    let items = (recs as Rec[]).filter((r) =>
      type === "all" ? (r.type === "food" || r.type === "attraction") : r.type === type,
    );
    if (cityFilter !== "all") items = items.filter((r) => r.city === cityFilter);
    items = items.filter((r) => recMatchesQuery(r, query));
    if (recentOnly) items = items.filter((r) => recentIds.has(r.id));
    if (sourceFilter !== "all") items = items.filter((r) => recSources?.byRec[r.id]?.includes(sourceFilter) ?? false);
    if (type === "all") {
      items = [...items].sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
    } else if (pos) {
      items = [...items].sort((a, b) => {
        const origin = { latitude: pos.lat, longitude: pos.lon };
        const da = locationDistanceKm(origin, a) ?? Infinity;
        const db = locationDistanceKm(origin, b) ?? Infinity;
        if (da !== db) return da - db;
        return a.name.localeCompare(b.name);
      });
    } else {
      items = [...items].sort((a, b) => a.name.localeCompare(b.name));
    }
    return items;
  }, [recs, type, cityFilter, pos, query, recentOnly, recentIds, sourceFilter, recSources]);


  if (isLoading) return <ListSkeleton />;
  if (list.length === 0) {
    if (query.trim() || cityFilter !== "all" || sourceFilter !== "all" || recentOnly || type !== "all") {
      return <EmptyState variant="recs" title={query.trim() ? `לא נמצאו תוצאות עבור "${query}"` : "לא נמצאו תוצאות במסננים האלה"} hint="אפשר לאפס את המסננים ולנסות שוב" cta={
        <button type="button" onClick={onResetFilters}
          className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <RotateCcw size={16} /> איפוס מסננים
        </button>
      } />;
    }
    return (
      <section aria-labelledby="recs-start-title" className="rounded-2xl border border-border bg-card/60 p-4">
        <h2 id="recs-start-title" className="text-base font-semibold text-foreground">מאיפה מתחילים?</h2>
        <p className="mt-1 text-[13px] text-muted-foreground">המקומות נשמרים קודם בהמלצות; הוספה למסלול היא שלב נפרד.</p>
        <div className="mt-3 space-y-2">
          {discoverEnabled && (
            <button type="button" onClick={onDiscover} className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-border bg-card px-4 text-start text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Compass size={18} className="shrink-0 text-accent" /> גלו מקומות ביעד
            </button>
          )}
          <button type="button" onClick={onImportAI} className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-border bg-card px-4 text-start text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Sparkles size={18} className="shrink-0" /> המלצות בעזרת ChatGPT / Claude
          </button>
          <button type="button" onClick={onImportMap} className="flex min-h-12 w-full items-center gap-3 rounded-xl border border-border bg-card px-4 text-start text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Download size={18} className="shrink-0" /> ייבוא מפת המלצות
          </button>
        </div>
        <button type="button" onClick={onAdd}
          className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl text-sm font-medium text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Plus size={16} /> או הוספה ידנית
        </button>
      </section>
    );
  }

  const shown = list.slice(0, limit);

  return (
    <div className="space-y-2.5">
      {shown.map((r) => (
        <PlaceCard
          key={r.id}
          rec={r}
          onEdit={() => onEdit(r)}
          distance={type !== "all" && pos ? locationDistanceKm({ latitude: pos.lat, longitude: pos.lon }, r) : null}
          selectionMode={selectionMode}
          selected={selectedIds.has(r.id)}
          onToggleSelect={() => onToggleSelect(r.id)}
          isRecent={recentIds.has(r.id)}
          sourceNames={(recSources?.byRec[r.id] ?? []).map((id) => sourceNames.get(id)).filter((n): n is string => !!n)}
          onAddToDay={() => { setDayPickerRec(r); onOverlayOpenChange(true); }}
          onOverlayOpenChange={onOverlayOpenChange}
        />
      ))}
      <div className="flex flex-col items-center gap-2 pt-2 pb-1">
        <div className="text-xs text-muted-foreground">מוצגות {shown.length} מתוך {list.length}</div>
        {shown.length < list.length && (
          <button type="button" onClick={() => setLimit((n) => n + PAGE_SIZE)}
            className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            הצג עוד
          </button>
        )}
      </div>

      <BottomSheet open={!!dayPickerRec} onOpenChange={(open) => { if (!open) closeDayPicker(); }} title={dayPickerRec ? `הוסף את ${dayPickerRec.name} ליום` : ""}>
        {dayPickerRec && (
          <DaySuggestionPicker rec={dayPickerRec} days={days} disabled={addToDay.isPending}
            onOpenDay={closeDayPicker}
            onPick={(dayId, time) => {
              if (!dayPickerRec || addingRef.current) return;
              addingRef.current = true;
              addToDay.mutate({ rec: dayPickerRec, dayId, time });
            }} />
        )}
      </BottomSheet>
    </div>
  );
}

function PlaceCard({
  rec, distance, onEdit, selectionMode, selected, onToggleSelect, isRecent = false, sourceNames = [], onAddToDay, onOverlayOpenChange,
}: {
  rec: Rec;
  distance: number | null;
  onEdit: () => void;
  selectionMode: boolean;
  selected: boolean;
  onToggleSelect: () => void;
  isRecent?: boolean;
  sourceNames?: string[];
  onAddToDay: () => void;
  onOverlayOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const [imgFailed, setImgFailed] = useState(false);
  const [markBookedOpen, setMarkBookedOpen] = useState(false);

  const setStatus = useMutation({
    mutationFn: async (status: "wishlist" | "visited" | "skipped") => {
      const { error } = await supabase.from("recommendations").update({ status }).eq("id", rec.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["recs"] }),
  });

  const refreshRecs = () => {
    qc.invalidateQueries({ queryKey: ["recs"] });
    qc.invalidateQueries({ queryKey: ["rec-sources"] });
    qc.invalidateQueries({ queryKey: ["linked-recs"] });
    qc.invalidateQueries({ queryKey: ["day-entries"] });
    qc.invalidateQueries({ queryKey: ["documents"] });
    qc.invalidateQueries({ queryKey: ["expenses"] });
  };
  // "בטל" puts the recommendation back with the same id, its sources and its links.
  const del = useMutation({
    mutationFn: () => deleteWithUndo("recommendations", rec.id, RECOMMENDATION_DELETE),
    onSuccess: ({ undo }) => { refreshRecs(); showUndoToast("נמחק", undo, { onUndone: refreshRecs, undoneMessage: "שוחזר" }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const { confirm: askConfirm, dialog: confirmDialog } = useConfirm();

  const typeLabel = rec.type === "food" ? "אוכל" : rec.type === "hotel" ? "לינה" : "אטרקציה";

  const statusBadge = {
    wishlist: { label: "רשימה", cls: "bg-muted text-muted-foreground" },
    visited: { label: "ביקרנו", cls: "text-[color:var(--accent-3)]", style: { background: "color-mix(in oklab, var(--accent-3) 18%, transparent)" } },
    skipped: { label: "דילגנו", cls: "bg-muted text-muted-foreground line-through" },
  }[rec.status as "wishlist" | "visited" | "skipped"];

  const stop = (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); };
  const [businessPhoto, setBusinessPhoto] = useState<string | null>(null);
  // A saved photo is shown as-is (including previously saved Google photos);
  // the on-demand business photo is only a fallback when none is saved.
  const displayPhoto = rec.photo_url ?? businessPhoto;

  const cardInner = (
    <div data-category={rec.type} className={`rec-list-card relative overflow-hidden rounded-2xl border bg-card p-3.5 transition-colors ${selected ? "border-primary ring-2 ring-ring/30" : "border-border"}`}>
      <div className="rec-card-header flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="rec-category rounded-full bg-accent/10 px-2 py-1 text-[11px] font-medium text-accent">{typeLabel}</span>
          <motion.span
            key={rec.status}
            initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            style={"style" in statusBadge ? statusBadge.style : undefined}
            className={`rounded-full px-2 py-1 text-[10px] ${statusBadge.cls}`}
          >{statusBadge.label}</motion.span>
          {isRecent && (
            <span className="rounded-full bg-primary/10 px-2 py-1 text-[10px] font-medium text-primary">חדש מ־Discover</span>
          )}
          {sourceNames.length > 0 && (
            <span
              title={sourceNames.join(" · ")}
              aria-label={`מקורות: ${sourceNames.join(", ")}`}
              className="inline-flex max-w-[12rem] items-center gap-1 rounded-full border border-border px-2 py-1 text-[10px] text-muted-foreground"
            >
              <span className="truncate">מ־{sourceNames[0]}</span>
              {sourceNames.length > 1 && <span className="shrink-0 font-medium">+{sourceNames.length - 1}</span>}
            </span>
          )}
        </div>
        {selectionMode ? (
          <button
            onClick={(e) => { stop(e); onToggleSelect(); }}
            aria-label={selected ? "בטל בחירה" : "בחר"}
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border border-border bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {selected
              ? <CheckSquare size={19} className="text-primary" />
              : <Square size={18} className="text-muted-foreground" />}
          </button>
        ) : (
          <div className="flex shrink-0 items-center gap-1">
            <button onClick={(e) => { stop(e); onEdit(); }} aria-label="ערוך"
              className="flex min-h-11 min-w-11 items-center justify-center rounded-xl text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Pencil size={16} />
            </button>
            <button onClick={async (e) => {
              stop(e);
              if (!(await askConfirm(deleteConfirmOpts(`למחוק את ${rec.name}?`, "אפשר לבטל מיד אחרי המחיקה.")))) return;
              if (assertOnline()) del.mutate();
            }} aria-label="מחק"
              className="flex min-h-11 min-w-11 items-center justify-center rounded-xl text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <Trash2 size={16} />
            </button>
          </div>
        )}
      </div>

      <div className="rec-card-content mt-2 flex items-start gap-3">
        {displayPhoto && !imgFailed && (
          <img
            src={displayPhoto ?? undefined}
            alt=""
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="rec-photo h-[72px] w-[72px] shrink-0 rounded-[13px] border border-border object-cover min-[390px]:h-20 min-[390px]:w-20"
          />
        )}
        <div className="min-w-0 flex-1">
        <h2 className="rec-name break-words text-base font-bold leading-snug text-foreground" dir="auto">{rec.name}</h2>
        {rec.city && <div className="mt-1 text-xs font-medium text-muted-foreground" dir="auto">{rec.city}</div>}
        {rec.address && (
          <div className="mt-1 flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground" dir="auto">
            <MapPin size={13} className="mt-0.5 shrink-0" />
            <span className="min-w-0 break-words">{rec.address}</span>
          </div>
        )}
        {(() => {
          const chip = bookingChip(rec.booking_deadline, rec.booking_status, todayLocal());
          if (!chip) return null;
          const cls =
            chip.tone === "booked" ? "bg-[color:var(--accent-3)]/15 text-[color:var(--accent-3)]"
            : chip.tone === "red" ? "bg-red-500/15 text-red-600"
            : chip.tone === "orange" ? "bg-amber-500/15 text-amber-600"
            : "bg-muted text-muted-foreground";
          return (
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${cls} ${chip.pulse ? "animate-pulse" : ""}`}>
                {chip.label}
              </span>
              {rec.booking_status !== "booked" && !selectionMode && (
                <button
                  onClick={(e) => { e.stopPropagation(); setMarkBookedOpen(true); onOverlayOpenChange(true); }}
                  className="rounded-full border border-border px-2.5 py-0.5 text-[11px] font-medium h-auto min-h-0"
                >
                  ✅ סמן כהוזמן
                </button>
              )}
            </div>
          );
        })()}
        <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          {distance != null && Number.isFinite(distance) && (
            <span>{fmtDistance(distance)}</span>
          )}
        </div>
        <RecommendationBusiness id={rec.id} placeId={rec.provider_place_id} name={rec.name} tripId={getActiveTripId()} onPhoto={(url) => { setBusinessPhoto(url); setImgFailed(false); }} />
        {rec.notes && (
          <div className="text-xs text-muted-foreground mt-1.5 line-clamp-2 whitespace-pre-line">{rec.notes}</div>
        )}
        {rec.status === "visited" && rec.rating && (
          <div className="text-xs mt-1 text-[color:var(--accent-2)]">{"★".repeat(rec.rating)}{"☆".repeat(5 - rec.rating)}</div>
        )}
        {rec.status === "visited" && rec.review && (
          <div className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{rec.review}</div>
        )}
        </div>
      </div>

        {!selectionMode && (
          <>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {recNavHref(rec) && (
                <a href={recNavHref(rec) ?? undefined} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border bg-background text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <Navigation size={14} /> ניווט
                </a>
              )}
              <button onClick={(e) => { stop(e); onAddToDay(); }}
                className={`rec-add-day ${recNavHref(rec) ? "" : "col-span-2"} inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-primary px-3 text-xs font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}>
                <Plus size={15} /> הוסף ליום
              </button>
            </div>
            <div className="rec-visit-actions mt-2 flex flex-wrap gap-x-4 gap-y-2 border-t border-border/60 pt-2 text-xs">
              {rec.status !== "visited" && <button onClick={(e) => { stop(e); setStatus.mutate("visited"); }} className="text-muted-foreground min-h-0 h-auto p-0">סמן שביקרנו</button>}
              {rec.status !== "skipped" && <button onClick={(e) => { stop(e); setStatus.mutate("skipped"); }} className="text-muted-foreground min-h-0 h-auto p-0">דילגנו</button>}
              {rec.status !== "wishlist" && <button onClick={(e) => { stop(e); setStatus.mutate("wishlist"); }} className="text-muted-foreground min-h-0 h-auto p-0">חזרה לרשימה</button>}
            </div>
          </>
        )}
      </div>
  );


  return (
    <>
      {/* Outside the card: clicks in the dialog must not reach the card's own onClick. */}
      {confirmDialog}
      {selectionMode ? (
        <div
          role="checkbox"
          tabIndex={0}
          aria-checked={selected}
          aria-label={`${selected ? "בטל בחירה של" : "בחר את"} ${rec.name}`}
          onClick={onToggleSelect}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onToggleSelect();
            }
          }}
          className="cursor-pointer rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          {cardInner}
        </div>
      ) : recNavHref(rec) ? (
        <div
          role="link"
          tabIndex={0}
          aria-label={`פתח את ${rec.name} ב-Google Maps`}
          className="cursor-pointer rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          onClick={() => window.open(recNavHref(rec) ?? "", "_blank", "noopener,noreferrer")}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget) return;
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              window.open(recNavHref(rec) ?? "", "_blank", "noopener,noreferrer");
            }
          }}
        >
          {cardInner}
        </div>
      ) : (
        cardInner
      )}
      {/* Rendered outside cardInner: the card wrapper is a Maps link, and
          portal events still bubble through the React tree — the sheet must
          not sit inside the clickable card. */}
      {markBookedOpen && (
        <MarkBookedSheet
          recId={rec.id}
          open={markBookedOpen}
          onOpenChange={(o) => { setMarkBookedOpen(o); onOverlayOpenChange(o); }}
        />
      )}
    </>
  );
}


// ─────────────────────────────────────────────────────────────────
// Add / Edit form (food / attraction / hotel base fields)
// ─────────────────────────────────────────────────────────────────

function RecForm({ defaultType, existing, onDone, onShowExisting }: { defaultType: RecType; existing?: Rec; onDone: () => void; onShowExisting?: (rec: ExistingRecRef) => void }) {
  const qc = useQueryClient();
  const match = useServerFn(matchNewRecommendation);
  const [placeId, setPlaceId] = useState<string | null>(existing?.provider_place_id ?? null);
  const [type, setType] = useState<RecType>((existing?.type as RecType) ?? defaultType);
  const [name, setName] = useState(existing?.name ?? "");
  const [city, setCity] = useState(existing?.city ?? "");
  const [address, setAddress] = useState(existing?.address ?? "");
  const [url, setUrl] = useState(existing?.google_maps_url ?? "");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [bookingDeadline, setBookingDeadline] = useState(existing?.booking_deadline ?? "");
  const [bookingTime, setBookingTime] = useState(existing?.booking_time ?? "");
  const [bookingUrl, setBookingUrl] = useState(existing?.booking_url ?? "");
  const [bookingNote, setBookingNote] = useState(existing?.booking_note ?? "");
  const [bookingStatus, setBookingStatus] = useState<"none" | "booked">(
    (existing?.booking_status as "none" | "booked") ?? "none",
  );
  const [bookingOpen, setBookingOpen] = useState(!!existing?.booking_deadline);
  const [photoUrl, setPhotoUrl] = useState<string | null>(existing?.photo_url ?? null);
  const [googleRating, setGoogleRating] = useState<number | null>(
    existing?.google_rating != null ? Number(existing.google_rating) : null,
  );
  const [googleRatingCount, setGoogleRatingCount] = useState<number | null>(
    existing?.google_rating_count ?? null,
  );
  const [selectedCoords, setSelectedCoords] = useState<{ lat: number; lng: number } | null>(
    existing ? resolveDayLocation(existing) : null,
  );
  const [placeSelected, setPlaceSelected] = useState<{ name: string; address: string } | null>(
    existing ? { name: existing.name, address: existing.address ?? "" } : null,
  );
  const [manualMode, setManualMode] = useState(!!existing);
  const [duplicateOf, setDuplicateOf] = useState<ExistingRecRef | null>(null);
  const emptied = useEmptiedGuard();
  useFormDirty({
    type, name, city, address, url, notes, bookingDeadline, bookingTime, bookingUrl, bookingNote,
    bookingStatus, photoUrl, lat: selectedCoords?.lat ?? null, lng: selectedCoords?.lng ?? null,
  });

  function handlePlace(p: SelectedPlace) {
    setDuplicateOf(null);
    setName(p.name);
    setAddress(p.address);
    setUrl(p.google_maps_url);
    setSelectedCoords(resolveDayLocation(p));
    setPlaceId(p.placeId ?? null);
    // Google media is fetched on demand, never stored over user photos.
    if (p.city) setCity(p.city);
    setGoogleRating(null);
    setGoogleRatingCount(null);
    setPlaceSelected({ name: p.name, address: p.address });
  }

  function clearPlace() {
    setDuplicateOf(null);
    setManualMode(false);
    setPlaceId(null);
    setPlaceSelected(null);
    setName("");
    setAddress("");
    setUrl("");
    setSelectedCoords(null);
    // Keep the user-uploaded photo when changing a Google selection.
    setGoogleRating(null);
    setGoogleRatingCount(null);
  }

  const save = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error("שם חסר");
      if (!city.trim()) throw new Error("עיר חסרה");
      const coords = selectedCoords ?? resolveDayLocation({ google_maps_url: url });
      let identity = placeId;
      if (!existing && !identity && coords) {
        try { identity = (await match({ data: { tripId: getActiveTripId(), name: name.trim(), latitude: coords.lat, longitude: coords.lng } })).proposed?.id ?? null; } catch { /* Optional matching must not fail pin-only creation. */ }
      }
      const basePayload = {
        type, name: name.trim(), city: city.trim(),
        address: address.trim() || null,
        google_maps_url: url.trim() || null,
        notes: notes.trim() || null,
        latitude: coords?.lat ?? null,
        longitude: coords?.lng ?? null,
        // Never strip an already-saved photo on edit — editing notes must not
        // wipe the photo from the recommendation and its linked day stops.
        photo_url: photoUrl,
        ...(existing?.provider_place_id ? {} : { provider: identity ? "google" : null, provider_place_id: identity }),
        booking_deadline: bookingDeadline || null,
      };
      // Booked → booking fields + status are written ONLY via the atomic RPC.
      // Not booked → regular update writes status 'none' (linked document is kept).
      const isBooked = bookingStatus === "booked";
      const bookingDetails = { booking_time: bookingTime, booking_url: bookingUrl, booking_note: bookingNote };
      const payload = isBooked
        ? basePayload
        : {
            ...basePayload,
            booking_time: bookingTime.trim() || null,
            booking_url: bookingUrl.trim() || null,
            booking_note: bookingNote.trim() || null,
            booking_status: "none",
          };
      if (existing) {
        // The stored row just before the edit: only fields that differ are written, and "בטל"
        // puts back exactly their previous values.
        const { data: before, error: readErr } = await supabase
          .from("recommendations")
          .select("*")
          .eq("id", existing.id)
          .maybeSingle();
        if (readErr) throw readErr;
        if (!before) throw new Error("ההמלצה כבר לא קיימת");
        let recRes: Awaited<ReturnType<typeof updateWithUndo>>;
        try {
          recRes = await updateWithUndo("recommendations", existing.id, before, payload);
        } catch (error) {
          return rethrowRecDuplicate(error, getActiveTripId(), identity);
        }
        if (isBooked) await markRecommendationBooked(existing.id, bookingDetails);
        // The booking RPC (status, details, document) has no exact undo: then no "בטל".
        const bookingWritten = isBooked && (
          before.booking_status !== "booked"
          || (before.booking_time ?? "") !== bookingTime.trim()
          || (before.booking_url ?? "") !== bookingUrl.trim()
          || (before.booking_note ?? "") !== bookingNote.trim()
        );
        // Two-way sync to linked day stops: only the fields this edit changed. A field the edit
        // did not touch (e.g. an address the recommendation never had) never overwrites a stop.
        const SYNC: Record<string, string> = {
          name: "title", address: "location_name", latitude: "latitude", longitude: "longitude",
          google_maps_url: "google_maps_url", photo_url: "photo_url",
        };
        const entryPatch: Row = {};
        for (const k of recRes.keys) if (SYNC[k]) entryPatch[SYNC[k]] = (payload as Row)[k];
        const syncCols = Object.keys(entryPatch);
        const { data: linkedEntries, error: linkedErr } = await supabase
          .from("day_entries")
          .select(["id", "day_id", ...syncCols].join(", "))
          .eq("linked_recommendation_id", existing.id);
        if (linkedErr) throw linkedErr;
        const linked = (linkedEntries ?? []) as unknown as Row[];
        const entryUndos: Array<() => Promise<void>> = [];
        if (linked.length > 0 && syncCols.length > 0) {
          for (const entry of linked) {
            const r = await updateWithUndo("day_entries", String(entry.id), entry, entryPatch);
            if (r.changed) entryUndos.push(r.undo);
          }
        }
        const dayIds = syncCols.length > 0 ? [...new Set(linked.map((e) => String(e.day_id)))] : [];
        const changed = recRes.changed || entryUndos.length > 0;
        const undo = changed && !bookingWritten
          ? async () => {
              for (const u of entryUndos) await u();
              await recRes.undo();
            }
          : null;
        return { syncedDays: dayIds, undo };
      } else {
        const { data: inserted, error } = await supabase
          .from("recommendations")
          .insert({ trip_id: getActiveTripId(), ...payload })
          .select("id")
          .single();
        if (error) await rethrowRecDuplicate(error, getActiveTripId(), identity);
        if (!inserted) throw new Error("השמירה נכשלה");
        if (isBooked) await markRecommendationBooked(inserted.id, bookingDetails);
        return { syncedDays: [] as string[], undo: null };
      }
    },
    onSuccess: (result) => {
      const refresh = () => {
        invalidateBookingQueries(qc);
        for (const dayId of result.syncedDays) {
          qc.invalidateQueries({ queryKey: ["day-entries", dayId] });
        }
        qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
        qc.invalidateQueries({ queryKey: ["linked-recs"] });
      };
      refresh();
      const message = result.syncedDays.length > 0
        ? `✅ עודכן גם ב-${result.syncedDays.length} ימים במסלול`
        : existing ? "נשמר" : "נוסף";
      if (result.undo) showUndoToast(message, result.undo, { onUndone: refresh });
      else toast.success(message);
      onDone();
    },
    onError: (e: Error) => {
      // a partial write (row saved, booking RPC failed) must still show up
      qc.invalidateQueries({ queryKey: ["recs"] });
      if (e instanceof RecDuplicateError) {
        // The sheet overlay covers toasts, so the link to the saved place lives inside the form.
        setDuplicateOf(e.existing && e.existing.id !== existing?.id ? e.existing : null);
        toast.error(e.message);
        return;
      }
      toast.error(e.message);
    },
  });

  const seg = (t: RecType, label: string, emoji: string, tint: string) => (
    <button type="button" onClick={() => setType(t)}
      className={`flex-1 h-11 rounded-md text-sm flex items-center justify-center gap-1 min-h-0 ${type === t ? "text-white" : "text-muted-foreground bg-transparent"}`}
      style={type === t ? { background: tint } : undefined}>
      <span>{emoji}</span>{label}
    </button>
  );

  if (type === "hotel" && !existing) {
    return (
      <div className="flex flex-col pt-1">
        <div className="flex gap-1 bg-muted rounded-lg p-1 mb-3 shrink-0">
          {seg("food", "אוכל", "🍜", "var(--accent-2)")}
          {seg("attraction", "אטרקציה", "⛩", "var(--accent)")}
          {seg("hotel", "לינה", "🏨", "var(--accent-3)")}
        </div>
        <HotelForm onDone={onDone} />
      </div>
    );
  }

  return (
    <form
      id="recommendation-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!assertOnline()) return;
        setDuplicateOf(null);
        if (existing) {
          // Emptying notes / address or removing the location asks first.
          const coords = selectedCoords ?? resolveDayLocation({ google_maps_url: url });
          const next = {
            notes: notes.trim() || null,
            address: address.trim() || null,
            latitude: coords?.lat ?? null,
            longitude: coords?.lng ?? null,
          };
          if (!(await emptied.check(emptiedFields(existing, diffPatch(existing, next).patch)))) return;
        }
        save.mutate();
      }}
      className="flex min-w-0 max-w-full flex-col pt-1 pb-2"
    >
      {emptied.dialog}
      <div className="sticky top-0 z-10 min-w-0 max-w-full pt-1 pb-2 bg-card">
        <div className="flex min-w-0 gap-1 bg-muted rounded-lg p-1">
          {seg("food", "אוכל", "🍜", "var(--accent-2)")}
          {seg("attraction", "אטרקציה", "⛩", "var(--accent)")}
          {seg("hotel", "לינה", "🏨", "var(--accent-3)")}
        </div>
      </div>

      <div className="min-w-0 max-w-full space-y-3 [&_input]:text-base [&_select]:text-base [&_textarea]:text-base">
        {duplicateOf && (
          <div role="alert" className="rounded-lg border border-border bg-muted px-3 py-2.5 text-sm flex items-center gap-3">
            <span className="flex-1 min-w-0">המקום כבר שמור בהמלצות בשם <bdi className="font-medium">{duplicateOf.name}</bdi></span>
            {onShowExisting && (
              <button type="button" onClick={() => onShowExisting(duplicateOf)}
                className="shrink-0 min-h-11 px-3 rounded-lg border border-border text-[color:var(--accent)] font-medium">
                הצג
              </button>
            )}
          </div>
        )}
        {!manualMode && !placeSelected && (
          <>
            <PlacesSearch onSelect={handlePlace} fieldProfile="expense" />
            <button
              type="button"
              onClick={() => setManualMode(true)}
              className="text-xs text-muted-foreground underline min-h-0 h-auto p-0"
            >
              הוסף ידנית
            </button>
          </>
        )}

        {placeSelected && (
          <div className="rounded-lg border border-[color:var(--accent-3)]/40 bg-[color:var(--accent-3)]/10 py-2.5 px-3 text-xs flex items-start gap-3">
            {photoUrl && (
              <img src={photoUrl} alt="" className="w-10 h-10 rounded-md object-cover shrink-0" />
            )}
            <div className="flex-1 min-w-0">
              <div className="text-[color:var(--accent-3)]">✅ {placeSelected.name}</div>
              {placeSelected.address && (
                <div className="text-muted-foreground truncate" dir="ltr">{placeSelected.address}</div>
              )}
            </div>
            <button type="button" onClick={clearPlace}
              className="text-[color:var(--accent)] underline min-h-0 h-auto p-0 shrink-0">שנה</button>
          </div>
        )}

        {(manualMode || placeSelected) && (
          <>
            <Field label="שם"><input required value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-lg bg-background border border-input px-3 h-10" /></Field>
            <Field label="עיר"><input required value={city} onChange={(e) => setCity(e.target.value)} dir="ltr" className="w-full rounded-lg bg-background border border-input px-3 h-10" /></Field>
            <Field label="אזור / שכונה"><input value={address} onChange={(e) => setAddress(e.target.value)} dir="ltr" className="w-full rounded-lg bg-background border border-input px-3 h-10" /></Field>
            {manualMode && !placeSelected && (
              <Field label="לינק גוגל מפות">
                <input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." dir="ltr" className="w-full rounded-lg bg-background border border-input px-3 h-10" />
                {url.trim() && (
                  parseLatLngFromMapsUrl(url)
                    ? <div className="text-[11px] text-[color:var(--accent-3)] mt-1">✅ מיקום זוהה</div>
                    : <div className="text-[11px] text-[color:var(--accent-2)] mt-1">⚠️ לא זוהה מיקום — לא יופיע במפה</div>
                )}
              </Field>
            )}
            <Field label="הערות"><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-lg bg-background border border-input px-3 py-2 min-h-[56px]" /></Field>
            <div className="rounded-lg border border-border overflow-hidden">
              <button type="button" onClick={() => setBookingOpen((v) => !v)}
                className="w-full h-11 px-3 flex items-center justify-between bg-muted/40 text-sm min-h-0">
                <span>🎟 פרטי הזמנה</span>
                <span className="text-muted-foreground text-xs">{bookingOpen ? "▲" : "▼"}</span>
              </button>
              {bookingOpen && (
                <div className="p-3 space-y-3">
                  <Field label="מתי להזמין עד?">
                    <DateField value={bookingDeadline} onChange={setBookingDeadline} placeholder="בחר תאריך" />
                  </Field>
                  <Field label="שעה">
                    <input value={bookingTime} onChange={(e) => setBookingTime(e.target.value)}
                      placeholder="09:00 — אם יש שעה מדויקת"
                      className="w-full rounded-lg bg-background border border-input px-3 h-10" />
                  </Field>
                  <Field label="קישור להזמנה">
                    <input type="url" value={bookingUrl} onChange={(e) => setBookingUrl(e.target.value)}
                      placeholder="https://..." dir="ltr"
                      className="w-full rounded-lg bg-background border border-input px-3 h-10" />
                  </Field>
                  <Field label="הערה">
                    <input value={bookingNote} onChange={(e) => setBookingNote(e.target.value)}
                      placeholder="נגמר מהר, להזמין 30 יום מראש"
                      className="w-full rounded-lg bg-background border border-input px-3 h-10" />
                  </Field>
                  <div className="flex gap-1 bg-muted rounded-lg p-1">
                    <button type="button" onClick={() => setBookingStatus("none")}
                      className={`flex-1 h-9 rounded-md text-xs min-h-0 ${bookingStatus === "none" ? "bg-card shadow-sm" : "text-muted-foreground bg-transparent"}`}>
                      טרם הוזמן
                    </button>
                    <button type="button" onClick={() => setBookingStatus("booked")}
                      className={`flex-1 h-9 rounded-md text-xs min-h-0 ${bookingStatus === "booked" ? "text-white" : "text-muted-foreground bg-transparent"}`}
                      style={bookingStatus === "booked" ? { background: "var(--accent-3)" } : undefined}>
                      ✅ הוזמן
                    </button>
                  </div>
                </div>
              )}
            </div>
            <Field label="תמונה ראשית">
              <div className="max-w-full [&_.aspect-video]:h-36 [&_.aspect-video]:max-h-40 [&_.aspect-video]:max-w-full [&_.aspect-video]:aspect-auto">
                <PhotoUploader value={photoUrl} onChange={setPhotoUrl} folder="recs" />
              </div>
            </Field>

            {type === "hotel" && !existing && (
              <div className="text-xs text-muted-foreground bg-muted/50 rounded-lg p-2">
                פרטי שהות (תאריכים, מחיר, ביטול) יוגדרו בכרטיס המלון לאחר השמירה.
              </div>
            )}
          </>
        )}
      </div>

      {(manualMode || placeSelected) && (
        <BottomSheetFooter>
          <button type="submit" form="recommendation-form" disabled={save.isPending}
            className="w-full h-11 rounded-xl bg-[color:var(--accent)] text-white font-medium disabled:opacity-50">
            {save.isPending ? "שומר..." : "שמור"}
          </button>
        </BottomSheetFooter>
      )}
    </form>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><label className="text-xs text-muted-foreground">{label}</label><div className="mt-1">{children}</div></div>;
}

// ─────────────────────────────────────────────────────────────────
// Hotels tab
// ─────────────────────────────────────────────────────────────────


function HotelsList({ onEdit: _onEdit, query, onResetFilters, onAdd, onOverlayOpenChange }: {
  onEdit: (r: Rec) => void;
  query: string;
  onResetFilters: () => void;
  onAdd: () => void;
  onOverlayOpenChange: (open: boolean) => void;
}) {
  const { data: hotels = [], isLoading, isError } = useHotels();
  const [editHotel, setEditHotel] = useState<Hotel | null>(null);

  const filtered = useMemo(
    () => (hotels as Hotel[]).filter((h) =>
      matchesQuery([h.hotel_name, h.city, h.address, h.notes, h.post_stay_review, TYPE_KEYWORDS.hotel], query),
    ),
    [hotels, query],
  );

  if (isLoading) return <ListSkeleton />;
  if (isError) return <EmptyState variant="hotels" title="לא הצלחנו לטעון את המלונות" hint="כדאי לנסות שוב בעוד רגע" />;

  return (
    <>
      {filtered.length === 0 ? (
        <EmptyState variant="hotels" title={query ? `לא נמצאו מלונות עבור "${query}"` : "אין מלונות עדיין"} hint={query ? "אפשר לאפס את החיפוש ולנסות שוב" : "אפשר להתחיל בהוספת המלון הראשון לטיול"} cta={query ? (
          <button type="button" onClick={onResetFilters}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <RotateCcw size={16} /> איפוס מסננים
          </button>
        ) : (
          <button type="button" onClick={onAdd}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Plus size={18} /> הוספת מלון ראשון
          </button>
        )} />
      ) : (
        <div className="space-y-2">
          {filtered.map((h) => <HotelCard key={h.id} h={h} onEdit={() => { setEditHotel(h); onOverlayOpenChange(true); }} />)}
        </div>
      )}

      <BottomSheet open={!!editHotel} onOpenChange={(open) => { if (!open) setEditHotel(null); onOverlayOpenChange(open); }} title="ערוך מלון">
        {editHotel && <HotelForm existing={editHotel} onDone={() => { setEditHotel(null); onOverlayOpenChange(false); }} />}
      </BottomSheet>
    </>
  );
}

/** Near-me map: an itinerary stop (not a saved recommendation). Navigate, or open its day. */
function RouteStopCard({ stop, days, onDone }: { stop: RouteStopPoint; days: Array<{ id: string; day_number: number }>; onDone: () => void }) {
  const navigate = Route.useNavigate();
  const dayById = new Map(days.map((d) => [d.id, d]));
  return (
    <div className="space-y-3 pb-2" dir="rtl">
      <p className="inline-flex items-center gap-1.5 rounded-full bg-[#0E9F8E]/15 px-2.5 py-1 text-xs font-semibold text-[#0B7F72] dark:text-[#5FD3C4]">
        📍 {routeDaysLabel(stop.dayNumbers)}
      </p>
      <a
        href={navigationHref({ title: stop.title, latitude: stop.point.lat, longitude: stop.point.lng })}
        target="_blank"
        rel="noreferrer"
        onClick={onDone}
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Navigation size={16} /> נווט ליעד
      </a>
      <div className="flex flex-wrap gap-2">
        {stop.dayIds.map((dayId) => (
          <button
            key={dayId}
            type="button"
            onClick={() => { onDone(); void navigate({ to: "/itinerary/$dayId", params: { dayId } }); }}
            className="min-h-11 flex-1 rounded-xl border border-border bg-card px-3 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            פתח את יום {dayById.get(dayId)?.day_number ?? ""}
          </button>
        ))}
      </div>
    </div>
  );
}

function HotelCard({ h, onEdit }: { h: Hotel; onEdit: () => void }) {
  const qc = useQueryClient();
  const { data: days = [] } = useDays();
  const today = todayLocal();
  const [imgFailed, setImgFailed] = useState(false);
  const nights = h.checkin_date && h.checkout_date ? Math.max(1, daysBetween(h.checkin_date, h.checkout_date)) : 0;
  const totalCalc = nights > 0 && h.price_per_night_ils
    ? Number(h.price_per_night_ils) * nights
    : Number(h.total_cost_ils ?? 0);

  const dd = h.cancellation_deadline ? daysBetween(today, h.cancellation_deadline) : null;
  let statusLabel = "", statusCls = "text-muted-foreground", urgent = false;
  if (dd !== null) {
    if (dd < 0) { statusLabel = "עבר"; statusCls = "text-muted-foreground"; }
    else if (dd <= 3) { statusLabel = "🔴 דחוף"; statusCls = "text-[color:var(--accent-2)]"; urgent = true; }
    else if (dd <= 7) { statusLabel = "🟡 שים לב"; statusCls = "text-yellow-500"; }
    else { statusLabel = "🟢 בטוח"; statusCls = "text-[color:var(--accent-3)]"; }
  }
  const postStay = h.checkout_date && h.checkout_date < today;

  const matchingDays = h.checkin_date && h.checkout_date
    ? days.filter((d) => d.date >= h.checkin_date! && d.date < h.checkout_date!)
    : [];

  const del = useMutation({
    mutationFn: async () => {
      await deleteHotelCascade(h.id);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["hotels"] });
      qc.invalidateQueries({ queryKey: ["day-entries"] });
      qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
      qc.invalidateQueries({ queryKey: ["expenses"] });
      toast.success("המלון, כניסות המסלול וההוצאות נמחקו");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const addToItinerary = useMutation({
    mutationFn: async () => {
      if (!h.checkin_date || !h.checkout_date) throw new Error("חסרים תאריכים");
      if (matchingDays.length === 0) throw new Error("התאריכים של המלון לא חופפים למסלול");
      return syncHotelToItinerary(h, days);
    },
    onSuccess: (r) => {
      qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
      qc.invalidateQueries({ queryKey: ["expenses"] });
      qc.invalidateQueries({ queryKey: ["day-entries"] });
      toast.success(`נוסף למסלול · ${r.nights} לילות · ${ils(r.total)}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const canAddToItinerary = !!(h.checkin_date && h.checkout_date) && matchingDays.length > 0;

  return (
    <div className={`rounded-2xl border bg-card p-3.5 ${urgent ? "border-accent-2" : "border-border"}`}>
      <div className="flex items-start justify-between gap-2">
        {h.photo_url && !imgFailed && (
          <img src={h.photo_url} alt="" loading="lazy" onError={() => setImgFailed(true)}
            className="h-[72px] w-[72px] shrink-0 rounded-[13px] border border-border object-cover min-[390px]:h-20 min-[390px]:w-20" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="break-words font-semibold text-foreground" dir="auto">{h.hotel_name}</span>
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
              {h.type === "ryokan" ? "ריוקאן" : "מלון"}
            </span>
          </div>
          {h.city && <div className="text-xs text-muted-foreground" dir="ltr">{h.city}</div>}
        </div>
        <div className="flex shrink-0 items-start gap-1">
          {statusLabel && (
            <motion.span
              animate={urgent ? { opacity: [1, 0.6, 1] } : {}}
              transition={urgent ? { duration: 1.5, repeat: Infinity } : {}}
              className={`text-xs ${statusCls}`}
            >{statusLabel}</motion.span>
          )}
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-muted/60 p-2.5 text-xs">
        <div><span className="text-muted-foreground">Check-in </span><span dir="ltr">{h.checkin_date && hebDate(h.checkin_date)}</span></div>
        <div><span className="text-muted-foreground">Check-out </span><span dir="ltr">{h.checkout_date && hebDate(h.checkout_date)}</span></div>
        <div><span className="text-muted-foreground">לילות </span>{nights}</div>
        <div><span className="text-muted-foreground">סה״כ </span>{ils(totalCalc)}</div>
      </div>
      {h.cancellation_deadline && (
        <div className="text-xs text-muted-foreground mt-1">ביטול חינם עד {hebDate(h.cancellation_deadline)}</div>
      )}
      {h.confirmation_url && (
        <a href={h.confirmation_url} target="_blank" rel="noreferrer" className="text-xs text-[color:var(--accent)] inline-flex items-center gap-1 mt-1">
          <ExternalLink size={10} /> אישור הזמנה
        </a>
      )}
      <div className="mt-2">
        <button
          onClick={() => addToItinerary.mutate()}
          disabled={!canAddToItinerary || addToItinerary.isPending}
          className="inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-xl bg-accent-3 px-3 text-xs font-medium text-primary-foreground disabled:opacity-40"
          title={!h.checkin_date || !h.checkout_date ? "חסרים תאריכים" : matchingDays.length === 0 ? "התאריכים לא חופפים למסלול" : ""}
        >
          {addToItinerary.isPending ? "מוסיף..." : `➕ הוסף למסלול${matchingDays.length ? ` (${matchingDays.length} לילות)` : ""}`}
        </button>
      </div>
      <div className="flex gap-2 mt-2 pt-2 border-t border-border/60">
        <button onClick={onEdit} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xl border border-border text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Pencil size={11} /> ערוך
        </button>
        <button onClick={() => { if (confirm(`למחוק את ${h.hotel_name}?\n\nהמלון, כניסות המסלול שלו וכל הוצאות הלינה שלו יימחקו.\nאי אפשר לבטל את המחיקה.`)) del.mutate(); }} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xl border border-border text-xs text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <Trash2 size={11} /> מחק
        </button>
      </div>
      {postStay && <PostStayForm hotel={h} />}
    </div>
  );
}

function PostStayForm({ hotel }: { hotel: Hotel }) {
  const qc = useQueryClient();
  const [rating, setRating] = useState(hotel.post_stay_rating ?? 0);
  const [review, setReview] = useState(hotel.post_stay_review ?? "");
  const emptied = useEmptiedGuard();
  const refresh = () => qc.invalidateQueries({ queryKey: ["hotels"] });
  const save = useMutation({
    mutationFn: () => updateWithUndo(
      "hotels",
      hotel.id,
      { post_stay_rating: hotel.post_stay_rating, post_stay_review: hotel.post_stay_review },
      { post_stay_rating: rating || null, post_stay_review: review || null },
    ),
    onSuccess: (res) => {
      refresh();
      if (res.changed) showUndoToast("נשמר", res.undo, { onUndone: refresh });
      else toast.success("נשמר");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const submit = async () => {
    if (!assertOnline()) return;
    const keys = emptiedFields({ post_stay_review: hotel.post_stay_review }, { post_stay_review: review || null });
    if (await emptied.check(keys)) save.mutate();
  };
  return (
    <div className="mt-3 pt-3 border-t border-border/60">
      {emptied.dialog}
      <div className="text-xs text-muted-foreground mb-1">דירוג לאחר השהות</div>
      <div className="flex gap-1 text-lg">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" onClick={() => setRating(n)}
            className={`min-h-0 h-auto ${n <= rating ? "text-[color:var(--accent-2)]" : "text-muted-foreground"}`}>★</button>
        ))}
      </div>
      <textarea rows={2} value={review} onChange={(e) => setReview(e.target.value)}
        placeholder="סקירה..." className="w-full mt-1 rounded-lg bg-background border border-input px-2 py-1 text-sm min-h-[50px]" />
      <button onClick={() => void submit()} disabled={save.isPending} className="mt-1 inline-flex min-h-11 items-center text-xs text-[color:var(--accent)] p-0">שמור דירוג</button>
    </div>
  );
}


function ListSkeleton() {
  return <div className="space-y-2.5 animate-pulse">{[0, 1, 2, 3].map(i => <div key={i} className="h-40 rounded-2xl border border-border bg-card" />)}</div>;
}

