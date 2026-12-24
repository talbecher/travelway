import { createFileRoute, useElementScrollRestoration, useNavigate, useRouter } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ChevronRight, ExternalLink, Pencil, Trash2, Plus, Check, X, Map as MapIcon, MapPin, Link2, GripVertical, Footprints, Bus, TrainFront, Navigation, Star } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useDays, useRecs, useTrip, useHotels, dayEntriesQuery } from "@/hooks/use-trip";
import { useActiveTripId } from "@/hooks/use-active-trip";
import { hebDate, hebWeekday, hebWeekdayShort, daysBetween } from "@/lib/format";
import { ENTRY_TYPES, getActiveTripId } from "@/lib/constants";
import { BottomSheet, useFormDirty, useSheetDirty } from "@/components/BottomSheet";
import { DISCARD_CONFIRM, deleteConfirmOpts, showUndoToast, useConfirm, useEmptiedGuard } from "@/components/DataGuard";
import { diffPatch, emptiedFields } from "@/lib/edit-guard";
import { deleteWithUndo, updateWithUndo } from "@/lib/undo-write";
import { flightNumberFromTitle, keepUnlessChanged, notesWithExtra, parseDescFields } from "@/lib/entry-desc";
import { ClientOnly } from "@/components/ClientOnly";
import { MapSkeleton } from "@/components/MapSkeleton";
import { DayDocumentsRow } from "@/components/DayDocuments";
import { saveRecommendation, addRecommendationToDay, recTypeIcon } from "@/lib/recommendations";
import { insertDayEntry, resortDayByTime } from "@/lib/day-entry-insert";
import { writeDisplayOrders } from "@/lib/day-order-write";
import { dayEntriesKey, planReorder, setDayEntriesOptimistic, withEntryPatch, withTimeEdit } from "@/lib/day-entries-cache";
import { sortByTimeKeepingFixed, timeToMinutes } from "@/lib/day-insert-order";
import {
  dayHotelAnchors,
  dayNearbyRecs,
  DAY_NEARBY_RECS_KM,
  stopDetailsNearbyRecs,
  type NearbyRec,
} from "@/lib/day-nearby-recs";
import type { MapNearbyRec } from "@/components/DayMap";
import { dayMapPlan } from "@/lib/day-map-plan";
import type { Tables } from "@/integrations/supabase/types";
import { findRecByPlaceId, isRecPlaceDuplicateError, recDuplicateMessage } from "@/lib/rec-duplicate";
import { parseLatLngFromMapsUrl, googleDirectionsUrl, mapsSearchUrl, TYPE_PIN_COLOR } from "@/lib/coords";
import { resolveDayLocation, dayEndpoint, endpointDirectionsUrl, nightHotelFor, stopReadLocation, type DayEndpoint, type StoredLocation } from "@/lib/day-location";
import { resolveMapsUrl } from "@/lib/maps-resolver.functions";
import { navigationHref } from "@/lib/stop-navigation";
import { useServerFn } from "@tanstack/react-start";
import { haversine, fmtDistance } from "@/lib/geo";
import { RecDescription } from "@/components/RecDescription";
import { computeOptimalOrder } from "@/lib/day-route-order";
import { daySearchArea, type SearchArea } from "@/lib/search-area";
import { PlacesSearch, type NearbyOption, type SelectedPlace } from "@/components/PlacesSearch";
import { toast } from "sonner";
import { assertOnline } from "@/hooks/use-online";
import { useDayWeather } from "@/hooks/use-weather";
import { WeatherIcon } from "@/components/WeatherIcon";

import { DateField } from "@/components/DateField";
import { HotelForm, type Hotel } from "@/components/HotelForm";
import { formHasLocation, locationSaveRule, storedHadLocation } from "@/lib/entry-location-rule";
import { isNavigable, missingLocation } from "@/lib/stop-kind";
import { syncHotelToItinerary } from "@/lib/hotels";
import { ExportAISheet } from "@/components/ExportAISheet";
import { ImportAISheet } from "@/components/ImportAISheet";
import { DaySnapshotsSheet } from "@/components/DaySnapshotsSheet";
import { MarkVisitedButton, type VisitableRec } from "@/components/MarkVisited";
import { cityFromLabel, stopVisitPlan, type StopVisitPlan } from "@/lib/stop-visit";
import { useStopVisit } from "@/hooks/use-stop-visit";
import { ChoiceDialog, StopRecLinkRow, StopRecUnlinkedRow, useChoiceDialog, useUnlinkStopRec } from "@/components/StopRecLink";
import { linkedRecNameConflict, stopNamesLinkedRec } from "@/lib/stop-rec-link";
import { ArrivalSheet } from "@/components/ArrivalSheet";
import { navitimeUrl, rome2rioUrl } from "@/lib/arrival-options";
import { isJapanTrip } from "@/lib/trip-country";
import { isTransportType, transportOptionsFor } from "@/lib/transport-types";
import { generateDayAIPrompt } from "@/lib/export-to-ai";
import { useBaseCurrency } from "@/lib/currency";
import { useTodayKey } from "@/hooks/use-today-key";
import { isReloadedEntry } from "@/lib/document-entry";
import { DayMapStopsBar } from "@/components/itinerary/DayMapStopsBar";
import { hhmmOf, todayStopStates, untilLabel } from "@/lib/today-stops";
import { Sparkles, Download, History, MoreHorizontal, Compass, Clock } from "lucide-react";
import { DayShareSheet } from "@/components/itinerary/DayShareSheet";
import { DiscoverSheet, useDiscoverAccess, type AddToDayResult } from "@/components/discover/DiscoverSheet";
import { StopMapSheet } from "@/components/StopMapSheet";

/** Discover is on unless the flag explicitly turns it off. */
const DISCOVER_ENABLED = import.meta.env.VITE_DISCOVER_ENABLED !== "false";




function DayWeatherLine({ city, date }: { city: string | null; date: string }) {
  const w = useDayWeather(city, date);
  if (!w) return null;
  return (
    <div className="flex flex-col items-end gap-0.5">
      <div className="inline-flex items-center gap-1 text-muted-foreground text-[10px]">
        <WeatherIcon condition={w.condition} size="sm" />
        <span dir="ltr" className="tabular-nums">{w.tempMax}° / {w.tempMin}°</span>
      </div>
      {w.precipitation > 5 && (
        <div className="inline-flex items-center gap-1 text-[10px] text-foreground bg-[color:var(--surface-2)] rounded-full px-2 py-0.5">
          💧 צפוי גשם
        </div>
      )}
    </div>
  );
}

import {
  DndContext,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  closestCenter,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CategoryIcon, isDefaultCategoryEmoji } from "@/components/CategoryIcon";
import { Button } from "@/components/ui/button";

const DayMap = lazy(() => import("@/components/DayMap"));

/** `?view=map`: the full-screen day map. A history entry of its own, so "back" closes only the map. */
type DaySearch = { view?: "map" };
/** Marks a map entry opened from this screen's list: closing it goes back instead of replacing. */
type MapEntryState = { dayMapFromList?: boolean };

export const Route = createFileRoute("/itinerary/$dayId")({
  validateSearch: (search: Record<string, unknown>): DaySearch => (search.view === "map" ? { view: "map" } : {}),
  head: () => ({
    meta: [
      { title: "תכנון היום | Travel Way" },
      { name: "description", content: "תחנות היום, שעות, מפה ואפשרויות הגעה במסלול האישי שלכם ב־Travel Way." },
      { property: "og:title", content: "תכנון היום | Travel Way" },
      { property: "og:description", content: "תחנות היום, שעות, מפה ואפשרויות הגעה במסלול האישי שלכם ב־Travel Way." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DayDetail,
});

type EntryType = "flight" | "hotel_checkin" | "attraction" | "food" | "transport" | "note";

type EntryRow = {
  id: string;
  entry_type: string;
  title: string;
  description: string | null;
  time_of_day: string | null;
  icon_emoji: string | null;
  google_maps_url: string | null;
  location_name: string | null;
  linked_recommendation_id: string | null;
  display_order: number;
  latitude: number | string | null;
  longitude: number | string | null;
  photo_url?: string | null;
  linked_hotel_id?: string | null;
  linked_location?: StoredLocation | null;
  recommendations?: StoredLocation | null;
};

const TYPE_COLOR: Record<string, string> = {
  food: "var(--accent-2)",
  attraction: "var(--accent)",
  transport: "var(--chart-3)",
  hotel_checkin: "var(--accent-3)",
  flight: "var(--chart-4)",
  note: "var(--chart-6)",
};

const TYPE_ICON: Record<string, string> = {
  flight: "✈️", hotel_checkin: "🏨", attraction: "⛩", food: "🍜", transport: "🚆", note: "📝",
};

/** Display only: app-default category emoji → CategoryIcon; custom/special stored emoji (e.g. 🧭) stays. */
function entryIcon(entry: { icon_emoji: string | null; entry_type: string }, size: number) {
  const def = TYPE_ICON[entry.entry_type];
  if (def && isDefaultCategoryEmoji(entry.icon_emoji, [def, "📍"])) return <CategoryIcon category={entry.entry_type} size={size} />;
  return entry.icon_emoji || def || "•";
}

function sortEntries(list: EntryRow[]): EntryRow[] {
  return [...list].sort((a, b) => {
    if (a.display_order !== b.display_order) return a.display_order - b.display_order;
    const ta = a.time_of_day ?? "";
    const tb = b.time_of_day ?? "";
    if (ta && tb) return ta.localeCompare(tb);
    if (ta && !tb) return -1;
    if (!ta && tb) return 1;
    return 0;
  });
}

function coordsOf(e: EntryRow): { lat: number; lng: number } | null {
  return resolveDayLocation(e, e.linked_location ?? e.recommendations);
}

function endpointOf(e: EntryRow): DayEndpoint | null {
  return dayEndpoint(e, e.linked_location ?? e.recommendations);
}

function placeName(stop: EntryRow, fallbackCity?: string | null): string {
  return stop.location_name?.trim() || stop.title?.trim() || fallbackCity?.trim() || "";
}


function DayDetail() {
  const { dayId } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { data: days = [] } = useDays();
  const { data: trip } = useTrip();
  const { data: locationHotels = [] } = useHotels();
  const isJapan = isJapanTrip(trip?.destination_country);
  const day = days.find((d) => d.id === dayId);
  const dayIndex = days.findIndex((d) => d.id === dayId);
  const previousDay = dayIndex > 0 ? days[dayIndex - 1] : undefined;
  const nextDay = dayIndex >= 0 ? days[dayIndex + 1] : undefined;

  const { data: rawEntries = [], isLoading } = useQuery(dayEntriesQuery(dayId));
  const sortedEntries = useMemo(() => sortEntries(rawEntries as EntryRow[]), [rawEntries]);

  const linkedRecIds = useMemo(
    () => sortedEntries.map((e) => e.linked_recommendation_id).filter((id): id is string => !!id),
    [sortedEntries]
  );

  const { data: linkedRecs = [] } = useQuery({
    queryKey: ["linked-recs", dayId, linkedRecIds.join(","), "location"],
    queryFn: async () => {
      if (linkedRecIds.length === 0) return [];
      const { data, error } = await supabase
        .from("recommendations")
        .select("id, name, status, visited_at, rating, review, city, notes, google_rating, google_maps_url, photo_url, latitude, longitude, booking_status")
        .in("id", linkedRecIds);
      if (error) throw error;
      return data ?? [];
    },
    enabled: linkedRecIds.length > 0,
    staleTime: 30_000,
  });

  const recById = useMemo(() => {
    return Object.fromEntries(linkedRecs.map((r) => [r.id, r]));
  }, [linkedRecs]);
  // The trip's saved recommendations (shared cached query): nearby lists, the stop map, and the
  // read-time match of a name-only stop to a saved place.
  const { data: allRecs = [], isSuccess: allRecsLoaded } = useRecs();
  // Read-time only (stopReadLocation): linked rec, linked hotel / tonight's matching hotel, then a
  // single saved recommendation the stop names. Nothing is written.
  const nightHotel = useMemo(() => nightHotelFor(locationHotels, day?.date), [locationHotels, day?.date]);
  const entries = useMemo(() => sortedEntries.map((entry) => ({
    ...entry,
    linked_location: stopReadLocation(entry, {
      linkedRec: entry.linked_recommendation_id ? recById[entry.linked_recommendation_id] : null,
      hotels: locationHotels,
      nightHotel,
      recs: allRecs,
    }),
  })), [sortedEntries, recById, locationHotels, nightHotel, allRecs]);

  // Place searches lean towards the day's stops (approximate area, never the user's position).
  // A flight's airport is not part of the area.
  const searchArea = useMemo(
    () => daySearchArea(entries.flatMap((e) => (e.entry_type === "flight" ? [] : coordsOf(e) ?? []))),
    [entries],
  );

  const [pickerOpen, setPickerOpen] = useState(false);
  const [entryType, setEntryType] = useState<EntryType | null>(null);
  const [editEntry, setEditEntry] = useState<EntryRow | null>(null);
  const [editLocationEntry, setEditLocationEntry] = useState<EntryRow | null>(null);
  // The stop sheet holds only the stop's id; the stop itself is read live from the day query, so
  // every change (time, location, description, visit, link) shows at once without reopening.
  const [detailsForId, setDetailsForId] = useState<string | null>(null);
  const detailsFor = useMemo(
    () => (detailsForId ? entries.find((x) => x.id === detailsForId) ?? null : null),
    [detailsForId, entries],
  );
  const setDetailsFor = useCallback((e: EntryRow | null) => setDetailsForId(e?.id ?? null), []);
  const [movingEntry, setMovingEntry] = useState<EntryRow | null>(null);
  const [noteOpen, setNoteOpen] = useState(false);
  const [navigateOpen, setNavigateOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [snapshotsOpen, setSnapshotsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [discoverOpen, setDiscoverOpen] = useState(false);
  // hidden from non-pilot users — same shared check as the recommendations screen
  const discoverAllowed = useDiscoverAccess();
  const discoverVisible = DISCOVER_ENABLED && discoverAllowed;

  const [highlightId, setHighlightId] = useState<string | null>(null);
  const { visitStop, ratingSheet } = useStopVisit();
  const { unlink: unlinkStopRec, relink: relinkStopRec } = useUnlinkStopRec();
  // The stop the open sheet just unlinked (its in-sheet "בטל").
  const [unlinkedFrom, setUnlinkedFrom] = useState<{ entryId: string; recId: string; name: string } | null>(null);
  // The open stop was deleted (here, by undo, or elsewhere): close its sheet.
  useEffect(() => {
    if (detailsForId && !isLoading && !detailsFor) {
      setDetailsForId(null);
      setUnlinkedFrom(null);
    }
  }, [detailsForId, detailsFor, isLoading]);
  const { ask: askChoice, dialog: choiceDialog } = useChoiceDialog();
  const tripId = useActiveTripId();
  const baseCurrency = useBaseCurrency();



  const refreshLocation = () => {
    qc.invalidateQueries({ queryKey: ["day-entries", dayId] });
    qc.invalidateQueries({ queryKey: ["recs", tripId] });
    qc.invalidateQueries({ queryKey: ["recs"] });
    qc.invalidateQueries({ queryKey: ["linked-recs"] });
  };
  const updateEntryLocation = useMutation({
    mutationFn: async ({ entry, place }: { entry: EntryRow; place: SelectedPlace }) => {
      const patch = {
        latitude: place.latitude,
        longitude: place.longitude,
        google_maps_url: place.google_maps_url,
      };
      // Values before, for "בטל" (only the fields that change are written and restored).
      const { data: before, error: beforeErr } = await supabase
        .from("day_entries")
        .select("latitude, longitude, google_maps_url")
        .eq("id", entry.id)
        .maybeSingle();
      if (beforeErr) throw beforeErr;
      const stopRes = await updateWithUndo("day_entries", entry.id, before ?? {}, patch);
      // The linked recommendation gets the point too, but only when the stop still names it
      // (stopNamesLinkedRec): a stop that became another place must not move that place.
      if (!entry.linked_recommendation_id) return { undo: stopRes.undo };
      const { data: rec, error: readErr } = await supabase
        .from("recommendations")
        .select("name, city, latitude, longitude, google_maps_url")
        .eq("id", entry.linked_recommendation_id)
        .maybeSingle();
      if (readErr) throw readErr;
      if (!rec || !stopNamesLinkedRec(entry, rec)) return { undo: stopRes.undo, skippedRec: rec?.name ?? null };
      const recRes = await updateWithUndo("recommendations", entry.linked_recommendation_id, rec, patch);
      return {
        undo: async () => {
          await recRes.undo();
          await stopRes.undo();
        },
      };
    },
    onSuccess: (res) => {
      refreshLocation();
      showUndoToast(
        res.skippedRec
          ? `✅ מיקום התחנה עודכן (ההמלצה ${res.skippedRec} לא שונתה)`
          : "✅ מיקום עודכן",
        res.undo,
        { onUndone: refreshLocation },
      );
      setEditLocationEntry(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [editingCity, setEditingCity] = useState(false);
  const [cityValue, setCityValue] = useState(day?.city_label ?? "");

  // View state — list / map are two modes of the same day.
  const mapOpen = Route.useSearch().view === "map";
  /** Distance from the user to the next stop, reported by the open map. */
  const [nextDistance, setNextDistance] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState(false);
  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [selectedSegment, setSelectedSegment] = useState<{ fromId: string; toId: string } | null>(null);
  const [segmentSheet, setSegmentSheet] = useState<{ fromId: string; toId: string } | null>(null);


  const listRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const cityGuard = useEmptiedGuard();
  const { confirm: askConfirm, dialog: confirmDialog } = useConfirm();
  const refreshDays = () => qc.invalidateQueries({ queryKey: ["days"] });
  const saveCity = useMutation({
    mutationFn: async () => {
      if (!day) return null;
      return updateWithUndo("itinerary_days", day.id, { city_label: day.city_label ?? null }, { city_label: cityValue });
    },
    onSuccess: (res) => {
      refreshDays();
      setEditingCity(false);
      if (res?.changed) showUndoToast("העיר נשמרה", res.undo, { onUndone: refreshDays });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  /** Save the city; clearing a non-empty one asks first. */
  const submitCity = async () => {
    if (!day || saveCity.isPending) return;
    if (!(await cityGuard.check(emptiedFields({ city_label: day.city_label }, { city_label: cityValue })))) return;
    saveCity.mutate();
  };
  /** Leave the city editor; with an unsaved change, ask first. */
  const cancelCityEdit = async () => {
    if (day && cityValue.trim() !== (day.city_label ?? "").trim() && !(await askConfirm(DISCARD_CONFIRM))) return;
    setEditingCity(false);
    setCityValue(day?.city_label ?? "");
  };

  const refreshEntries = () => {
    qc.invalidateQueries({ queryKey: ["day-entries", dayId] });
    qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
  };
  // A deleted stop can be put back exactly (same id, every column, its links).
  const del = useMutation({
    mutationFn: async (id: string) => deleteWithUndo("day_entries", id),
    onSuccess: ({ undo }) => {
      refreshEntries();
      showUndoToast("נמחק", undo, { onUndone: refreshEntries, undoneMessage: "שוחזר" });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  /**
   * Puts the day in `orderIds` order: the new order shows at once (cache), then only the rows
   * that moved are written (writeDisplayOrders: from the end back, stopping at the first error).
   * On failure the previous order comes back, "הסדר לא נשמר" is shown, the day is refetched and
   * the error is rethrown. Success refetches in the background; identical rows keep the view.
   */
  async function saveDayOrder(orderIds: string[]): Promise<void> {
    const rows = qc.getQueryData<EntryRow[]>(dayEntriesKey(dayId)) ?? (rawEntries as EntryRow[]);
    const plan = planReorder(rows, orderIds);
    if (plan.updates.length === 0) return;
    const rollback = setDayEntriesOptimistic<EntryRow>(qc, dayId, () => plan.rows);
    try {
      await writeDisplayOrders(plan.updates, supabase);
    } catch (e) {
      rollback();
      toast.error("הסדר לא נשמר", { description: e instanceof Error ? e.message : (e as { message?: string })?.message });
      refreshEntries();
      throw e;
    }
    refreshEntries();
  }

  const applyOptimalOrder = useMutation({
    mutationFn: async (order: EntryRow[]) => saveDayOrder(order.map((e) => e.id)),
    onSuccess: () => {
      setShowOptimizePreview(false);
      setZigzagDismissed(true);
      toast.success("✅ המסלול סודר מחדש לפי מרחקים");
    },
    // saveDayOrder already put the order back and said "הסדר לא נשמר".
    onError: () => {},
  });

  const moveEntry = useMutation({
    mutationFn: async ({ entryId, toDayId }: { entryId: string; toDayId: string }) => {
      const { error } = await supabase.from("day_entries").update({ day_id: toDayId }).eq("id", entryId);
      if (error) throw error;
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ["day-entries", dayId] });
      qc.invalidateQueries({ queryKey: ["day-entries", vars.toDayId] });
      qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
      const target = days.find((d) => d.id === vars.toDayId);
      toast.success(`✅ הועבר ליום ${target?.day_number ?? ""}`.trim());
      setMovingEntry(null);
      setDetailsFor(null);
      navigate({ to: "/itinerary" });
    },
    onError: (e: Error) => toast.error(e.message),
  });


  const reorder = useMutation({
    mutationFn: saveDayOrder,
    // saveDayOrder already put the order back and said "הסדר לא נשמר".
    onError: () => {},
  });

  // "Sort by time" (inside sort mode): every timed stop (lodging and booked included)
  // reorders by time within the timed slots; only untimed stops keep their positions.
  const timeSorted = useMemo(() => sortByTimeKeepingFixed(entries), [entries]);
  const timeSortChanges = timeSorted.some((e, i) => e.id !== entries[i]?.id);
  const sortByTime = useMutation({
    mutationFn: async () => {
      assertOnline();
      // Same shared path as the automatic resort (time edit, applied proposal).
      await resortDayByTime(dayId);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["day-entries", dayId] });
      qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
      toast.success("✅ התחנות מוינו לפי שעה");
    },
    onError: (e: Error) => {
      qc.invalidateQueries({ queryKey: ["day-entries", dayId] });
      toast.error(e.message);
    },
  });
  function confirmSortByTime() {
    if (sortByTime.isPending) return;
    if (!timeSortChanges) {
      toast.info("התחנות כבר מסודרות לפי שעה");
      return;
    }
    if (!confirm("למיין את התחנות לפי שעה?\nתחנות בלי שעה יישארו במקומן.")) return;
    sortByTime.mutate();
  }

  const quickAdd = useMutation({
    mutationFn: async (place: SelectedPlace) => {
      if (place.recId) {
        // A saved recommendation from the nearby suggestions is added as itself, linked.
        const res = await addSavedRecsToDay([place.recId]);
        if (res.failed.length > 0) throw new Error("שגיאה בהוספה");
        return { already: res.added === 0 };
      }
      await insertDayEntry({
        day_id: dayId,
        entry_type: "attraction",
        icon_emoji: TYPE_ICON.attraction,
        title: place.name,
        location_name: place.address || null,
        latitude: place.latitude,
        longitude: place.longitude,
        google_maps_url: place.google_maps_url,
        photo_url: place.photo_url,
        time_of_day: null,
      });
      return { already: false };
    },
    onSuccess: ({ already }) => {
      if (already) { toast.info("כבר ביום הזה"); return; }
      qc.invalidateQueries({ queryKey: ["day-entries", dayId] });
      qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
      toast.success("✅ נוסף למסלול");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const addNavigate = useMutation({
    mutationFn: async ({ place, note }: { place: SelectedPlace | null; note: string }) => {
      if (!place && !note.trim()) throw new Error("בחר מקום או הוסף טקסט");
      const title = place ? `נווט אל: ${place.name}` : `נווט אל: ${note.trim().slice(0, 60)}`;
      await insertDayEntry({
        day_id: dayId,
        entry_type: "transport",
        icon_emoji: "🧭",
        title,
        description: note.trim() || null,
        location_name: place?.address ?? null,
        latitude: place?.latitude ?? null,
        longitude: place?.longitude ?? null,
        google_maps_url: place?.google_maps_url ?? null,
        photo_url: place?.photo_url ?? null,
        time_of_day: null,
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["day-entries", dayId] });
      qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
      toast.success("✅ נוספה נקודת ניווט");
      setNavigateOpen(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function handleDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    const oldIndex = entries.findIndex((x) => x.id === active.id);
    const newIndex = entries.findIndex((x) => x.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;
    if (!assertOnline()) return;
    const next = arrayMove(entries, oldIndex, newIndex);
    reorder.mutate(next.map((r) => r.id));
  }

  /** Adds already-saved recommendations to this day; skips ones already linked. */
  async function addSavedRecsToDay(recIds: string[]): Promise<AddToDayResult> {
    const linked = new Set(
      (rawEntries as EntryRow[])
        .map((e) => e.linked_recommendation_id)
        .filter((v): v is string => !!v),
    );
    const pending = recIds.filter((id) => !linked.has(id));
    const skipped = recIds.length - pending.length;
    if (pending.length === 0) return { added: 0, skipped, failed: [] };

    const { data: recs, error } = await supabase
      .from("recommendations")
      .select("id, type, name, city, google_maps_url, latitude, longitude, photo_url")
      .in("id", pending);
    if (error) return { added: 0, skipped, failed: pending };

    let added = 0;
    const failed: string[] = [];
    for (const rec of recs ?? []) {
      try {
        await addRecommendationToDay(rec, dayId);
        added++;
      } catch {
        failed.push(rec.id);
      }
    }
    const missing = pending.filter((id) => !(recs ?? []).some((r) => r.id === id));
    failed.push(...missing);
    if (added > 0) {
      qc.invalidateQueries({ queryKey: ["day-entries", dayId] });
      qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
      qc.invalidateQueries({ queryKey: ["linked-recs"] });
    }
    return { added, skipped, failed };
  }

  /** "נתק המלצה" in the stop sheet: the cached stop follows at once (and its undo). */
  const followDetails = (entryId: string) => (linkedId: string | null) =>
    qc.setQueryData<EntryRow[]>(dayEntriesKey(dayId), (rows) =>
      rows ? withEntryPatch(rows, entryId, { linked_recommendation_id: linkedId }) : rows,
    );
  function unlinkDetailsStop(entry: EntryRow) {
    const recId = entry.linked_recommendation_id;
    if (!recId) return;
    const name = recById[recId]?.name ?? "";
    void unlinkStopRec(entry.id, recId, followDetails(entry.id)).then((ok) => {
      if (ok) setUnlinkedFrom({ entryId: entry.id, recId, name });
    });
  }
  function relinkDetailsStop() {
    const u = unlinkedFrom;
    if (!u) return;
    void relinkStopRec(u.entryId, u.recId, followDetails(u.entryId)).then((ok) => {
      if (ok) setUnlinkedFrom(null);
    });
  }

  /**
   * "היינו כאן" in the stop sheet (shared useStopVisit; closes the sheet first, as before). A stop
   * that names another place than its linked recommendation asks first: unlink (default), or
   * go on with that recommendation.
   */
  async function handleStopVisit(entry: EntryRow, plan: StopVisitPlan<VisitableRec>) {
    if (plan.kind === "none") return;
    const linked = plan.kind === "linked" ? recById[plan.rec.id] : undefined;
    if (linked && linkedRecNameConflict(entry, linked)) {
      askChoice({
        title: `התחנה מקושרת ל-${linked.name}`,
        description: `"${entry.title}" נראית כמו מקום אחר. לנתק את ההמלצה לפני סימון הביקור?`,
        choices: [
          { label: "נתק המלצה", primary: true, testId: "visit-unlink", onSelect: () => unlinkDetailsStop(entry) },
          {
            label: plan.visited ? `עריכת הדירוג של ${linked.name}` : `סמן ביקור ב-${linked.name}`,
            testId: "visit-keep",
            onSelect: () => {
              setDetailsFor(null);
              void visitStop(entry, plan);
            },
          },
        ],
      });
      return;
    }
    setDetailsFor(null);
    await visitStop(entry, plan);
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { delay: 120, tolerance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 120, tolerance: 6 } }),
  );

  const mapStops = useMemo(() => {
    const stops: { id: string; lat: number; lng: number; type: string; index: number; title: string; time: string | null }[] = [];
    // A pin carries the stop's number in the list, so a stop without a location leaves a gap.
    entries.forEach((e, i) => {
      const c = coordsOf(e);
      if (c) stops.push({ id: e.id, lat: c.lat, lng: c.lng, type: e.entry_type, index: i + 1, title: e.title, time: e.time_of_day });
    });
    return stops;
  }, [entries]);

  const stopIndexById = useMemo(() => {
    const m: Record<string, number> = {};
    for (const s of mapStops) m[s.id] = s.index;
    return m;
  }, [mapStops]);

  // Optional "nearby saved recommendations" map layer. Off by default; while off nothing is
  // fetched and DayMap receives no layer props, so the map is the plain stops-only map.
  const [showNearby, setShowNearby] = useState(false);
  const [selectedNearbyId, setSelectedNearbyId] = useState<string | null>(null);
  const [justAddedRecIds, setJustAddedRecIds] = useState<Set<string>>(() => new Set());
  // "הצג במפה" for one located stop (full-screen map with nearby saved recommendations).
  const [mapStopId, setMapStopId] = useState<string | null>(null);
  const mapStop = useMemo(() => {
    const e = mapStopId ? entries.find((x) => x.id === mapStopId) : null;
    const c = e ? coordsOf(e) : null;
    return e && c
      ? { id: e.id, title: e.title, entry_type: e.entry_type, time_of_day: e.time_of_day, lat: c.lat, lng: c.lng }
      : null;
  }, [mapStopId, entries]);
  // The stop details sheet lists saved recommendations near a located, non-note stop; it reads the
  // same trip recommendations query (and cache) as the map layer.
  const detailsPoint = useMemo(
    () => (detailsFor && detailsFor.entry_type !== "note" ? coordsOf(detailsFor) : null),
    [detailsFor],
  );
  const dayEntryRecIds = useMemo(() => {
    const ids = new Set<string>();
    for (const e of rawEntries as EntryRow[]) if (e.linked_recommendation_id) ids.add(e.linked_recommendation_id);
    return ids;
  }, [rawEntries]);
  const dayLinkedRecIds = useMemo(() => {
    const ids = new Set(justAddedRecIds);
    for (const e of rawEntries as EntryRow[]) if (e.linked_recommendation_id) ids.add(e.linked_recommendation_id);
    return ids;
  }, [rawEntries, justAddedRecIds]);
  const nearbyResult = useMemo(() => {
    if (!showNearby) return null;
    return dayNearbyRecs(allRecs, {
      stops: mapStops,
      hotelAnchors: dayHotelAnchors(locationHotels, day?.date),
      linkedRecIds: dayLinkedRecIds,
    });
  }, [showNearby, allRecs, mapStops, locationHotels, day?.date, dayLinkedRecIds]);
  const nearbyPins = useMemo<MapNearbyRec[] | null>(
    () => nearbyResult?.items.map((i) => ({
      id: i.rec.id, lat: i.point.lat, lng: i.point.lng, type: i.rec.type, title: i.rec.name, emoji: recTypeIcon(i.rec.type),
    })) ?? null,
    [nearbyResult],
  );
  const detailsNearby = useMemo(
    () =>
      detailsFor && detailsPoint
        ? stopDetailsNearbyRecs(allRecs, {
            stop: {
              id: detailsFor.id,
              title: detailsFor.title,
              entryType: detailsFor.entry_type,
              lat: detailsPoint.lat,
              lng: detailsPoint.lng,
            },
            linkedRecId: detailsFor.linked_recommendation_id,
          })
        : null,
    [detailsFor, detailsPoint, allRecs],
  );
  // "היינו כאן" path for the open stop sheet (linked / matched saved rec / create from the stop).
  const detailsVisitPlan = useMemo<StopVisitPlan<VisitableRec>>(
    () =>
      detailsFor
        ? stopVisitPlan(detailsFor, {
            linkedRec: detailsFor.linked_recommendation_id
              ? (recById[detailsFor.linked_recommendation_id] as (VisitableRec & StoredLocation) | undefined)
              : null,
            recs: allRecs,
            recsLoaded: allRecsLoaded,
            city: cityFromLabel(day?.city_label) || null,
          })
        : { kind: "none" },
    [detailsFor, recById, allRecs, allRecsLoaded, day?.city_label],
  );
  const detailsLinkConflict = useMemo(() => {
    const rec = detailsFor?.linked_recommendation_id ? recById[detailsFor.linked_recommendation_id] : undefined;
    return !!detailsFor && !!rec && linkedRecNameConflict(detailsFor, rec);
  }, [detailsFor, recById]);
  // "איך מגיעים לכאן": the located stop the arrival sheet targets (closes the details sheet).
  const [arrivalForId, setArrivalForId] = useState<string | null>(null);
  const arrivalStops = useMemo(
    () => entries.map((e) => ({ id: e.id, title: e.title, time_of_day: e.time_of_day, point: coordsOf(e) })),
    [entries],
  );
  const arrivalTarget = useMemo(() => {
    const e = arrivalForId ? entries.find((x) => x.id === arrivalForId) : null;
    const point = e ? coordsOf(e) : null;
    return e && point ? { id: e.id, title: e.title, point } : null;
  }, [arrivalForId, entries]);
  const arrivalHotel = useMemo(() => {
    const point = nightHotel ? resolveDayLocation(nightHotel) : null;
    return nightHotel && point ? { id: nightHotel.id, name: nightHotel.hotel_name?.trim() || "המלון", point } : null;
  }, [nightHotel]);
  const selectedNearby = selectedNearbyId
    ? nearbyResult?.items.find((i) => i.rec.id === selectedNearbyId) ?? null
    : null;
  useEffect(() => {
    setShowNearby(false);
    setSelectedNearbyId(null);
    setJustAddedRecIds(new Set());
    setMapStopId(null);
    setArrivalForId(null);
  }, [dayId]);
  useEffect(() => { if (!showNearby) setSelectedNearbyId(null); }, [showNearby]);

  const addingNearbyRef = useRef(false);
  const addNearby = useMutation({
    mutationFn: async (rec: Tables<"recommendations">) => addRecommendationToDay(rec, dayId),
    onSettled: () => { addingNearbyRef.current = false; },
    onSuccess: (_d, rec) => {
      setJustAddedRecIds((prev) => new Set(prev).add(rec.id));
      setSelectedNearbyId(null);
      qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
      qc.invalidateQueries({ queryKey: ["day-entries"] });
      qc.invalidateQueries({ queryKey: ["linked-recs"] });
      toast.success("נוסף ליום");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  function addNearbyToDay(rec: Tables<"recommendations">) {
    if (addingNearbyRef.current) return;
    if (dayLinkedRecIds.has(rec.id)) {
      toast.info("כבר ביום הזה");
      setSelectedNearbyId(null);
      return;
    }
    addingNearbyRef.current = true;
    addNearby.mutate(rec);
  }

  // ⚠️ route optimization: is the current stop order much longer than a
  // nearest-neighbor order starting from the first stop?
  const [zigzagDismissed, setZigzagDismissed] = useState(false);
  const [showOptimizePreview, setShowOptimizePreview] = useState(false);
  const optimize = useMemo(() => computeOptimalOrder(entries), [entries]);
  useEffect(() => { setZigzagDismissed(false); setShowOptimizePreview(false); }, [dayId]);

  // Switching day clears any selection that belongs to the previous day.
  useEffect(() => {
    setSelectedStopId(null);
    setSelectedSegment(null);
    setSegmentSheet(null);
    setSortMode(false);
  }, [dayId]);

  // Drop selections whose entries no longer exist (deleted / moved to another day).
  useEffect(() => {
    const ids = new Set(entries.map((e) => e.id));
    setSelectedStopId((cur) => (cur && !ids.has(cur) ? null : cur));
    setSelectedSegment((cur) => (cur && (!ids.has(cur.fromId) || !ids.has(cur.toId)) ? null : cur));
    setSegmentSheet((cur) => (cur && (!ids.has(cur.fromId) || !ids.has(cur.toId)) ? null : cur));
  }, [entries]);

  // Today's day: the current, next and past stops (same rule as the home card) are marked in the list,
  // and a fresh visit / reload opens the list on it. A history entry with a saved position (back,
  // forward) keeps that position; the decision is taken once per entry, on its first render.
  const todayKey = useTodayKey();
  const isTripToday = !!day?.date && day.date === todayKey;
  const [nowHHMM, setNowHHMM] = useState(() => hhmmOf(new Date()));
  useEffect(() => {
    if (!isTripToday) return;
    setNowHHMM(hhmmOf(new Date()));
    const timer = window.setInterval(() => setNowHHMM(hhmmOf(new Date())), 60_000);
    return () => window.clearInterval(timer);
  }, [isTripToday]);
  const stopStates = useMemo(
    () => (isTripToday ? todayStopStates(entries, nowHHMM, isNavigable) : null),
    [isTripToday, entries, nowHHMM],
  );
  const currentStopId = stopStates?.currentId ?? null;
  const nextStopId = stopStates?.nextId ?? null;
  const mapPlan = useMemo(() => dayMapPlan(entries, mapStops.map((s) => s.id), stopStates), [entries, mapStops, stopStates]);
  const router = useRouter();
  const entryKey = router.latestLocation.state.__TSR_key ?? router.latestLocation.href;
  const windowRestore = useElementScrollRestoration({
    getElement: () => (typeof window === "undefined" ? undefined : window),
  });
  const paneRestore = useElementScrollRestoration({ id: "day-list-pane" });
  const nowScrollRef = useRef<{ key: string; done: boolean } | null>(null);
  // Entries already decided while this screen is mounted: coming back from the map must not re-scroll.
  const nowScrollSeen = useRef(new Set<string>());
  if (nowScrollRef.current?.key !== entryKey) {
    nowScrollRef.current = {
      key: entryKey,
      done: nowScrollSeen.current.has(entryKey) || ((windowRestore != null || paneRestore != null) && !isReloadedEntry(entryKey)),
    };
  }
  useEffect(() => {
    const state = nowScrollRef.current;
    if (!state || !day || isLoading) return;
    if (state.done) { nowScrollSeen.current.add(state.key); return; }
    // Decided once: not today, map / sort mode, or before the first stop → leave the list as is.
    if (!isTripToday || mapOpen || sortMode || !currentStopId) {
      state.done = true;
      nowScrollSeen.current.add(state.key);
      return;
    }
    let raf2 = 0;
    // Two frames: after the router's own restore / scroll-to-top for this navigation.
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        const pane = listRef.current;
        const card = cardRefs.current[currentStopId];
        if (!pane || !card || nowScrollRef.current !== state) return;
        state.done = true;
        nowScrollSeen.current.add(state.key);
        const group = (card.closest(".day-stop-group") as HTMLElement | null) ?? card;
        const top = pane.scrollTop + group.getBoundingClientRect().top - pane.getBoundingClientRect().top;
        // Near the top of the list pane (itself in the screen's upper third), so the next stop shows below.
        pane.scrollTo({ top: Math.max(0, Math.round(top - 8)), behavior: "auto" });
      });
    });
    return () => { cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); };
  }, [entryKey, day, isLoading, isTripToday, mapOpen, sortMode, currentStopId]);

  const scrollToCard = useCallback((id: string) => {
    setHighlightId(id);
    const el = cardRefs.current[id];
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 1600);
  }, []);

  function openPicker() {
    setEntryType(null);
    setPickerOpen(true);
  }

  // The map is a layer over the list, which stays mounted: its scroll position is never touched.
  function showMap() {
    void navigate({
      to: "/itinerary/$dayId", params: { dayId }, search: { view: "map" }, resetScroll: false,
      state: (prev) => ({ ...prev, dayMapFromList: true } as typeof prev),
    });
  }

  function closeMap() {
    if ((router.latestLocation.state as MapEntryState).dayMapFromList) router.history.back();
    else void navigate({ to: "/itinerary/$dayId", params: { dayId }, search: {}, replace: true, resetScroll: false });
  }

  /** Another day inside the map replaces the entry: one "back" still leaves the map. */
  function showMapDay(id: string) {
    void navigate({ to: "/itinerary/$dayId", params: { dayId: id }, search: { view: "map" }, replace: true, resetScroll: false, state: (prev) => prev });
  }

  // "Back" from a map that moved to another day lands on the day it was opened from: show the list
  // of the day that was on the map instead.
  const lastView = useRef({ dayId, mapOpen });
  useLayoutEffect(() => {
    const prev = lastView.current;
    lastView.current = { dayId, mapOpen };
    if (prev.mapOpen && !mapOpen && prev.dayId !== dayId) {
      void navigate({ to: "/itinerary/$dayId", params: { dayId: prev.dayId }, search: {}, replace: true });
    }
  }, [dayId, mapOpen, navigate]);

  // Leaving the map drops what was selected on it.
  useEffect(() => {
    if (mapOpen) return;
    setSelectedStopId(null);
    setSelectedSegment(null);
    setSelectedNearbyId(null);
  }, [mapOpen]);

  const mapCloseRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!mapOpen) return;
    mapCloseRef.current?.focus({ preventScroll: true });
    const prev = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
    return () => { document.documentElement.style.overflow = prev; };
  }, [mapOpen]);

  // Pane height from the space actually left between the header and the bottom nav.
  const paneRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [paneH, setPaneH] = useState<number | null>(null);
  const [overlayH, setOverlayH] = useState(0);
  useEffect(() => {
    const measure = () => {
      const el = paneRef.current;
      if (el) {
        const top = el.getBoundingClientRect().top;
        const nav = document.querySelector("[data-bottom-nav]") as HTMLElement | null;
        const navH = nav ? nav.getBoundingClientRect().height : 0;
        setPaneH(Math.max(260, Math.round(window.innerHeight - top - navH)));
      }
      setOverlayH(overlayRef.current ? Math.round(overlayRef.current.getBoundingClientRect().height) : 0);
    };
    measure();
    const t = window.setTimeout(measure, 120);
    window.addEventListener("resize", measure);
    // The header can grow after the first measure (weather line loads async),
    // which pushes the pane down and clips its bottom — re-measure on any size change.
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    if (ro) {
      // The root covers every block above the pane (header, city row, tabs, banners):
      // any of them growing after the first measure shifts the pane down and would
      // otherwise leave it too tall, clipping the quick-add under the bottom nav.
      if (rootRef.current) ro.observe(rootRef.current);
      if (paneRef.current) ro.observe(paneRef.current);
      // The map's bottom bar / card: the attribution and the map buttons sit above it.
      if (overlayRef.current) ro.observe(overlayRef.current);
      const nav = document.querySelector("[data-bottom-nav]");
      if (nav) ro.observe(nav);
    }
    return () => { window.clearTimeout(t); window.removeEventListener("resize", measure); ro?.disconnect(); };
  }, [mapOpen, selectedStopId, selectedSegment, selectedNearbyId, entries.length, day?.id]);


  if (!day) return <div className="pt-6 text-center text-muted-foreground">יום לא נמצא</div>;

  const hasAnyEntries = entries.length > 0;
  const nowStateOf = (id: string) =>
    currentStopId === id ? "now" as const : nextStopId === id ? "next" as const : stopStates?.pastIds.has(id) ? "past" as const : undefined;
  const mapBottomPad = overlayH ? overlayH + 24 : 48;



  const selectedEntry = selectedStopId ? entries.find((e) => e.id === selectedStopId) ?? null : null;
  const segmentEntries = segmentSheet
    ? {
        from: entries.find((e) => e.id === segmentSheet.fromId) ?? null,
        to: entries.find((e) => e.id === segmentSheet.toId) ?? null,
      }
    : null;

  return (
    <div ref={rootRef} className="-mx-4 day-visual-preview">
      <style>{`
        .day-visual-preview {
          --day-rail: #5555A0;
          --day-rail-soft: #ECECF6;
          --day-stop-surface: #FFFCF7;
          --cat-transport-bg: #E5EDDC; --cat-transport-fg: #42612E;
          --cat-attraction-bg: #E8EBF8; --cat-attraction-fg: #48559A;
          --cat-lodging-bg: #F0E2EF; --cat-lodging-fg: #804674;
          --cat-food-bg: #FBE4D8; --cat-food-fg: #AE4728;
        }
        html.dark .day-visual-preview {
          --day-rail: #B0AAE6;
          --day-rail-soft: #303045;
          --day-stop-surface: var(--card);
          --cat-transport-bg: #293C29; --cat-transport-fg: #B9D69D;
          --cat-attraction-bg: #30364E; --cat-attraction-fg: #B9C4ED;
          --cat-lodging-bg: #422D40; --cat-lodging-fg: #E3B4DA;
          --cat-food-bg: #482F27; --cat-food-fg: #F4B298;
        }
        .day-visual-preview .day-header { padding-block: 4px; }
        .day-visual-preview .day-header-list {
          display: flex; flex-wrap: nowrap; align-items: center; gap: 0;
        }
        .day-visual-preview .day-header-list > button { flex-shrink: 0; width: 44px; height: 44px; }
        .day-visual-preview .day-header-copy { text-align: center; padding-inline: 2px; }
        .day-visual-preview .day-header-copy h1 {
          font-size: 17px; font-weight: 800; line-height: 1.2; letter-spacing: 0;
        }
        .day-visual-preview .day-header-sub {
          display: flex; align-items: center; justify-content: center; gap: 6px;
          flex-wrap: nowrap; white-space: nowrap; overflow: hidden; margin-top: 1px;
        }
        @media (max-width: 360px) {
          .day-visual-preview .day-header-list { padding-inline: 4px; }
          .day-visual-preview .day-header-sub { gap: 4px; }
          .day-visual-preview .day-city { padding-inline: 10px; }
        }
        .day-visual-preview .day-city-chip {
          display: inline-flex; align-items: center; gap: 6px; min-height: 44px; min-width: 0;
          max-width: 100%; padding-inline: 10px; border-radius: 999px;
          border: 1px solid var(--border); background: var(--card);
        }
        .day-visual-preview nav[aria-label="מעבר בין ימי המסלול"] button { min-height: 44px; }
        html:not(.dark) .day-visual-preview .day-city {
          padding-top: 4px;
        }
        html:not(.dark) .day-visual-preview .day-tabs-wrap {
          padding-top: 2px;
        }
        html:not(.dark) .day-visual-preview .day-city-row:not(.day-city-row-compact) {
          flex-wrap: wrap;
        }
        html:not(.dark) .day-visual-preview .day-city-card {
          padding-block: 2px;
        }
        html:not(.dark) .day-visual-preview .day-view-tabs {
          background: var(--card);
          padding: 2px;
        }
        html:not(.dark) .day-visual-preview .day-view-tabs [role="tab"] {
          min-height: 44px;
          font-size: 14px;
          font-weight: 600;
        }
        html:not(.dark) .day-visual-preview .day-view-tabs [aria-selected="true"] {
          background: var(--accent-text);
          color: var(--accent-foreground);
        }
        html:not(.dark) .day-visual-preview .day-list-actions {
          flex-wrap: wrap;
          row-gap: 4px;
          padding-top: 2px;
          padding-bottom: 0;
          flex-shrink: 0;
        }
        html:not(.dark) .day-visual-preview .day-list-pane {
          min-height: 0;
          padding-top: 6px;
          scroll-padding-block: 8px;
          overscroll-behavior-y: contain;
        }
        html:not(.dark) .day-visual-preview .day-quick-add {
          flex-shrink: 0;
        }
        html:not(.dark) .day-visual-preview .day-list-actions button {
          min-height: 44px;
          font-size: 13px;
          font-weight: 600;
          color: var(--accent-text);
          border-color: color-mix(in oklab, var(--accent-text) 30%, var(--border));
        }
        html:not(.dark) .day-visual-preview .day-list-actions [aria-pressed="true"] {
          background: var(--accent-text);
          color: var(--accent-foreground);
        }
        .day-visual-preview .day-stop-group { position: relative; isolation: isolate; }
        .day-visual-preview .day-stop-group::before {
          content: ""; position: absolute; inset-inline-start: 12px;
          top: -8px; bottom: -8px; width: 2px;
          background: var(--day-rail); pointer-events: none;
        }
        .day-visual-preview .day-stop-group:first-child::before { top: 20px; }
        .day-visual-preview .day-stop-group:last-child::before { bottom: auto; height: 28px; }
        .day-visual-preview .day-stop-group:last-child.day-stop-with-segment::before { height: 60px; }
        .day-visual-preview .day-stop-group:only-child::before { display: none; }
        .day-visual-preview .day-stop { width: 100%; isolation: isolate; }
        .day-visual-preview .day-stop-rail {
          position: absolute; inset-inline-start: 0; top: 8px; width: 26px;
          padding: 0; z-index: 1;
        }
        .day-visual-preview .day-stop-rail > div { display: none; }
        .day-visual-preview .day-stop-rail > span {
          width: 24px; height: 24px; margin: 0;
          background: var(--day-stop-surface); color: var(--day-rail);
          border: 2px solid var(--day-rail); font-size: 11px; font-weight: 800;
        }
        .day-visual-preview .day-stop-card {
          margin-inline-start: 32px; width: calc(100% - 32px); padding: 6px 10px;
          background: var(--day-stop-surface); border-radius: 8px;
          scroll-margin-block: 8px;
        }
        .day-visual-preview .day-stop-card button { min-height: 44px; min-width: 44px; }
        .day-visual-preview .day-stop-card img { width: 34px; height: 34px; border-radius: 8px; }
        .day-visual-preview .day-stop-icon { border-radius: 8px; width: 34px !important; height: 34px !important; }
        .day-visual-preview .day-stop .entry-title {
          font-size: 15px; font-weight: 700; line-height: 1.35;
          overflow-wrap: anywhere; min-width: 0; max-width: 100%;
          display: block; white-space: nowrap; text-overflow: ellipsis; overflow: hidden;
        }
        .day-visual-preview .day-stop-meta {
          margin-top: 1px; font-size: 12px; line-height: 1.4;
          flex-wrap: nowrap; white-space: nowrap; overflow: hidden;
        }
        .day-visual-preview .day-stop-meta > span[dir="ltr"] {
          font-size: 13px; font-weight: 800; color: var(--foreground);
        }
        .day-visual-preview .day-stop-now-chip {
          display: inline-flex; align-items: center; min-height: 20px; margin-bottom: 4px; padding-inline: 8px;
          border-radius: 999px; font-size: 12px; font-weight: 700; line-height: 1.2;
          color: var(--accent-text); border: 1px solid color-mix(in oklab, var(--accent-text) 45%, transparent);
        }
        .day-visual-preview .day-stop[data-now="now"] .day-stop-card {
          background: var(--accent-soft); border: 2px solid var(--accent) !important;
        }
        .day-visual-preview .day-stop[data-now="now"] .day-stop-now-chip {
          background: var(--accent-text); color: var(--card); border-color: transparent;
        }
        .day-visual-preview .day-stop[data-now="now"] .day-stop-rail > span {
          background: var(--accent-text); color: var(--card); border-color: var(--accent-text);
        }
        /* Past stops: the picture and weight fade, the text keeps a readable colour. */
        .day-visual-preview .day-stop[data-now="past"] :is(.day-stop-card img, .day-stop-icon) { opacity: .5; }
        .day-visual-preview .day-stop[data-now="past"] .day-stop-card { background: transparent; }
        .day-visual-preview .day-stop[data-now="past"] .entry-title { font-weight: 500; color: var(--muted-foreground); }
        .day-visual-preview .day-stop[data-now="past"] .day-stop-meta > span[dir="ltr"] { font-weight: 600; color: var(--muted-foreground); }
        .day-visual-preview .day-stop[data-now="past"] .day-stop-rail > span {
          border-color: var(--border); color: var(--muted-foreground);
        }
        .day-visual-preview .day-segment { padding-inline-start: 32px; min-height: 26px; }
        .day-visual-preview .day-segment-hint {
          padding-inline-start: 32px;
          min-height: 24px;
          display: flex; align-items: center;
          font-size: 11px; line-height: 1.5;
          color: var(--muted-foreground);
          overflow-wrap: anywhere;
        }
        .day-visual-preview .day-segment > span {
          inset-inline-start: 12px; width: 20px; border-color: var(--day-rail) !important;
        }
        .day-visual-preview .day-segment > div {
          padding: 0 4px !important; border-radius: 8px; min-height: 26px;
          background: var(--day-rail-soft) !important; flex-wrap: wrap; gap: 0;
        }
        .day-visual-preview .day-segment > div > button:first-of-type { min-height: 26px; height: 26px; }
        .day-visual-preview .day-segment button {
          background: transparent !important; color: var(--day-rail) !important;
          font-weight: 600; font-size: 12px; padding-inline: 8px;
        }
                .day-visual-preview .day-list-actions { flex-wrap: wrap; flex-shrink: 0; }
        .day-visual-preview .day-list-actions button { min-height: 44px; }
        .day-visual-preview .day-list-pane { min-height: 0; scroll-padding-block: 8px; }
        .day-visual-preview .day-quick-add { flex-shrink: 0; }
        html:not(.dark) .day-visual-preview .day-map-stop {
          border-top: 3px solid var(--accent-soft);
        }
        html:not(.dark) .day-visual-preview .day-map-title {
          font-size: 16px;
          line-height: 1.5;
          white-space: normal;
          overflow-wrap: anywhere;
        }
        html:not(.dark) .day-order-preview .day-order-row {
          padding-block: 12px;
          align-items: flex-start;
          flex-wrap: wrap;
        }
        html:not(.dark) .day-order-preview .day-order-title {
          font-size: 14px;
          font-weight: 600;
          line-height: 1.5;
          white-space: normal;
          overflow-wrap: anywhere;
        }
        html:not(.dark) .day-order-preview .day-order-confirm {
          background: var(--accent-text);
          color: var(--accent-foreground);
        }
      `}</style>
      {/* Day header */}
      {(() => {
        const totalLinked = entries.filter((e) => e.linked_recommendation_id).length;
        const visitedCount = entries.filter(
          (e) => e.linked_recommendation_id && recById[e.linked_recommendation_id]?.status === "visited"
        ).length;
        return (
          <div
            ref={headerRef}
            className="day-header relative w-full bg-background border-b border-border py-1"
            dir="rtl"
          >
            <div className="px-3 day-header-list">
              {/* Back — always first in RTL, 44×44 hit area */}
              <button
                onClick={() => navigate({ to: "/itinerary" })}
                aria-label="חזרה למסלול"
                className="shrink-0 w-11 h-11 rounded-full flex items-center justify-center text-foreground active:bg-[color:var(--surface-2)] transition-colors"
              >
                <ChevronRight size={20} />
              </button>

                <>
                  <button
                    type="button"
                    disabled={!previousDay}
                    aria-label={previousDay ? `יום קודם — יום ${previousDay.day_number}` : "יום קודם"}
                    onClick={() => { if (previousDay) navigate({ to: "/itinerary/$dayId", params: { dayId: previousDay.id } }); }}
                    className="rounded-full flex items-center justify-center text-muted-foreground active:bg-[color:var(--surface-2)] disabled:opacity-30"
                  >
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                  <div className="day-header-copy min-w-0 flex-1">
                    <h1 className="truncate text-foreground">יום {day.day_number}</h1>
                    <div className="day-header-sub text-[11px] text-muted-foreground">
                      <span className="truncate">{hebWeekday(day.date)}, {hebDate(day.date)}</span>
                      <DayWeatherLine city={day.city_label ?? null} date={day.date} />
                    </div>
                    {totalLinked > 0 && (
                      <p className="truncate text-[11px] text-muted-foreground/80">
                        ביקרתם ב-{visitedCount} מתוך {totalLinked} מקומות
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={!nextDay}
                    aria-label={nextDay ? `יום הבא — יום ${nextDay.day_number}` : "יום הבא"}
                    onClick={() => { if (nextDay) navigate({ to: "/itinerary/$dayId", params: { dayId: nextDay.id } }); }}
                    className="rounded-full flex items-center justify-center text-muted-foreground active:bg-[color:var(--surface-2)] disabled:opacity-30"
                  >
                    <ChevronRight size={18} className="rotate-180" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMoreOpen(true)}
                    aria-label="פעולות נוספות"
                    className="rounded-full flex items-center justify-center text-muted-foreground active:bg-[color:var(--surface-2)] transition-colors"
                  >
                    <MoreHorizontal size={18} />
                  </button>
                </>
            </div>
          </div>
        );
      })()}

      {!editingCity ? (
        <div className="day-city px-4 pt-1" dir="rtl">
          <div className="day-city-row day-city-row-compact flex items-center gap-2">
            <button
              type="button"
              onClick={() => { setCityValue(day.city_label ?? ""); setEditingCity(true); }}
              className="day-city-chip flex-1 text-right"
              aria-label={day.city_label ? "עריכת עיר ואזור היום" : "הוספת עיר או אזור היום"}
            >
              <MapPin size={15} className="shrink-0 text-[color:var(--accent)]" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground" dir="auto">{day.city_label?.trim() || "הוסיפו עיר או אזור"}</span>
              <Pencil size={13} className="shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
            <div className="shrink-0 w-[150px]">
        <div className="day-view-tabs inline-grid grid-cols-2 gap-0.5 p-0.5 rounded-full bg-[color:var(--surface-2)] border border-border w-full" role="tablist">
          {([
            { key: "list", label: "מסלול" },
            { key: "map", label: "מפה" },
          ] as const).map((t) => {
            const active = t.key === "list";
            return (
              <button
                key={t.key}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => { if (t.key === "map") showMap(); }}
                className={
                  "min-h-10 rounded-full text-[13px] font-medium transition-colors " +
                  (active ? "bg-[color:var(--accent)] text-white shadow-sm" : "text-muted-foreground")
                }
              >
                {t.label}
              </button>
            );
          })}
        </div>
            </div>
          </div>
        </div>
      ) : (
      <div className="day-city px-4 pt-1.5" dir="rtl">
        <div className="day-city-row flex items-center gap-2">
        <div className="day-city-card min-w-0 flex-1 rounded-2xl border border-border bg-card px-3 py-1.5">
        {editingCity ? (
          <div className="space-y-1.5">
            <div className="flex min-w-0 items-center gap-2">
              <MapPin size={17} className="shrink-0 text-[color:var(--accent)]" aria-hidden="true" />
              <input
                autoFocus
                value={cityValue}
                onChange={(e) => setCityValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void submitCity();
                  if (e.key === "Escape") void cancelCityEdit();
                }}
                dir="auto"
                placeholder="עיר או אזור"
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-border bg-background px-3 text-[14px] outline-none focus:border-[color:var(--accent)]"
              />
              <button type="button" onClick={() => void submitCity()} disabled={saveCity.isPending} aria-label="שמור עיר ואזור" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-[color:var(--accent)] text-white">
                <Check size={17} />
              </button>
              <button type="button" onClick={() => void cancelCityEdit()} aria-label="בטל עריכת עיר ואזור" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-border text-foreground">
                <X size={17} />
              </button>
            </div>
            <p className="mr-6 text-[11px] text-muted-foreground">אפשר לציין גם אזור, למשל: טוקיו · שינג׳וקו</p>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => { setCityValue(day.city_label ?? ""); setEditingCity(true); }}
            className="flex min-h-11 w-full items-center gap-2 text-right"
            aria-label={day.city_label ? "עריכת עיר ואזור היום" : "הוספת עיר או אזור היום"}
          >
            <MapPin size={17} className="shrink-0 text-[color:var(--accent)]" aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-[11px] font-medium text-muted-foreground">עיר ואזור היום</span>
              <span className="block break-words text-[14px] font-medium text-foreground" dir="auto">{day.city_label?.trim() || "הוסיפו עיר או אזור"}</span>
            </span>
            <Pencil size={15} className="shrink-0 text-muted-foreground" aria-hidden="true" />
          </button>
        )}
        </div>
        </div>
      </div>

      )}

      <DayDocumentsRow date={day.date} className="px-4 pt-1.5" />

      {editingCity && (
      <div className="day-tabs-wrap px-4 pt-1.5" dir="rtl">
        <div className="day-view-tabs inline-grid grid-cols-2 gap-0.5 p-0.5 rounded-full bg-[color:var(--surface-2)] border border-border w-full max-w-[240px]" role="tablist">
          {([
            { key: "list", label: "מסלול" },
            { key: "map", label: "מפה" },
          ] as const).map((t) => {
            const active = t.key === "list";
            return (
              <button
                key={t.key}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => { if (t.key === "map") showMap(); }}
                className={
                  "min-h-10 rounded-full text-[13px] font-medium transition-colors " +
                  (active ? "bg-[color:var(--accent)] text-white shadow-sm" : "text-muted-foreground")
                }
              >
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      )}

      {optimize.isSuboptimal && !zigzagDismissed && (
        <div className="mx-4 mt-2 rounded-xl border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/40 px-3.5 py-3">
          <div className="text-[13px] font-medium text-amber-800 dark:text-amber-200">⚠️ סדר המסלול לא אופטימלי</div>
          <div className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
            חיסכון אפשרי: ~{optimize.savedMinutes} דקות נסיעה{" "}
            <span dir="ltr" className="tabular-nums">({optimize.currentDistKm} ק״מ → {optimize.optimalDistKm} ק״מ)</span>
          </div>
          <div className="flex gap-2 mt-3">
            <button
              type="button"
              className="flex-1 min-h-11 rounded-xl bg-amber-500 text-white text-[13px] font-medium"
              onClick={() => setShowOptimizePreview(true)}
            >
              ✨ הצג סדר מוצע
            </button>
            <button
              type="button"
              className="flex-1 min-h-11 rounded-xl bg-transparent border border-amber-300 text-amber-700 dark:text-amber-300 text-[13px]"
              onClick={() => setZigzagDismissed(true)}
            >
              השאר כמו שהוא
            </button>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="px-4 pt-3 space-y-2 animate-pulse">
          {[0, 1, 2].map((i) => <div key={i} className="h-20 bg-card border border-border rounded-2xl" />)}
        </div>
      ) : !hasAnyEntries ? (
        <div className="px-4 pt-3">
          <EmptyDay
            onAdd={openPicker}
            onPickSaved={() => { setEntryType("attraction"); setPickerOpen(true); }}
            onDiscover={discoverVisible ? () => setDiscoverOpen(true) : undefined}
          />
        </div>
      ) : (
        <div ref={paneRef} className="relative flex flex-col" style={{ height: paneH ? `${paneH}px` : "calc(100dvh - 254px)" }}>
          {/* Summary + list actions */}
          <div className="day-list-actions px-4 pt-1 flex items-center justify-between gap-2" dir="rtl">
            <span className="text-[12px] text-muted-foreground">
              {entries.length} תחנות · סדר ידני
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSortMode((s) => !s)}
                className={
                  "min-h-9 px-3 rounded-full text-[12px] border inline-flex items-center gap-1 " +
                  (sortMode
                    ? "bg-[color:var(--accent)] text-white border-transparent"
                    : "bg-card text-foreground border-border")
                }
                aria-pressed={sortMode}
              >
                <GripVertical size={13} /> {sortMode ? "סיום סידור" : "סידור"}
              </button>
              <button
                type="button"
                onClick={() => setShowOptimizePreview(true)}
                disabled={optimize.optimalOrder === entries || entries.length < 3}
                className="min-h-9 px-3 rounded-full text-[12px] border border-[color:var(--accent)]/50 text-[color:var(--accent)] bg-card inline-flex items-center gap-1 disabled:opacity-40"
              >
                <Sparkles size={13} /> הצעת סדר
              </button>
            </div>
          </div>

          {sortMode && (
            <div className="day-sort-by-time px-4 pt-2 flex items-center justify-between gap-2" dir="rtl">
              <span className="text-[11px] text-muted-foreground min-w-0">גררו תחנות, או מיינו את כולן לפי שעה</span>
              <button
                type="button"
                onClick={confirmSortByTime}
                disabled={sortByTime.isPending}
                className="min-h-9 px-3 rounded-full text-[12px] border border-border bg-card text-foreground inline-flex items-center gap-1 shrink-0 disabled:opacity-40"
              >
                <Clock size={13} /> {sortByTime.isPending ? "ממיין..." : "מיין לפי שעה"}
              </button>
            </div>
          )}

          {/* List pane */}
          <div ref={listRef} data-scroll-restoration-id="day-list-pane" className="day-list-pane flex-1 overflow-y-auto px-4 pt-2 pb-6 relative">

            <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
              <SortableContext items={entries.map((e) => e.id)} strategy={verticalListSortingStrategy}>
                <div className="flex flex-col gap-2.5 overscroll-contain">
                  {entries.map((e, idx) => {
                    const b = endpointOf(e);
                    let prev: typeof e | null = null;
                    let a: DayEndpoint | null = null;
                    for (let i = idx - 1; i >= 0; i--) {
                      const c = endpointOf(entries[i]);
                      if (c) { prev = entries[i]; a = c; break; }
                    }
                    const bothCoords = a?.kind === "coords" && b?.kind === "coords";

                    return (
                      <div key={e.id} className={"day-stop-group" + (prev && a && b ? " day-stop-with-segment" : "")}>
                        {prev && a && b ? (
                          <SegmentRow
                            km={bothCoords && a?.kind === "coords" && b?.kind === "coords" ? haversine({ lat: a.lat, lon: a.lng }, { lat: b.lat, lon: b.lng }) : null}
                            onOpen={() => setSegmentSheet({ fromId: prev!.id, toId: e.id })}
                            onShowOnMap={bothCoords ? () => {
                              setSelectedStopId(null);
                              setSelectedSegment({ fromId: prev!.id, toId: e.id });
                              showMap();
                            } : undefined}
                          />
                        ) : idx > 0 && !b ? (
                          /* Subtle hint only — no guessed coordinates, no bulky row */
                          e.location_name?.trim() ? (
                            <div className="day-segment-hint flex flex-wrap items-center gap-2" dir="rtl">
                              <span className="min-w-0">יש רק שם מקום, בלי נקודה במפה</span>
                              <button
                                type="button"
                                onClick={() => setEditLocationEntry(e)}
                                className="shrink-0 min-h-7 px-2 rounded-full border border-border bg-card text-[11px] text-[color:var(--accent)] inline-flex items-center gap-1"
                              >
                                <MapIcon size={12} /> עדכן מיקום
                              </button>
                            </div>
                          ) : (
                            <div className="day-segment-hint" dir="rtl">
                              לתחנה אין מיקום שמור, ולכן אי אפשר להציג אפשרויות הגעה
                            </div>
                          )
                        ) : null}
                        <SortableEntry
                          entry={e}
                          isLast={idx === entries.length - 1}
                          nextTime={entries[idx + 1]?.time_of_day ?? null}
                          sequenceNumber={idx + 1}
                          highlighted={highlightId === e.id}
                          nowState={nowStateOf(e.id)}
                          nowLabel={
                            currentStopId === e.id
                              ? nextStopId ? `עכשיו · מ-${e.time_of_day?.slice(0, 5)}` : "האחרונה להיום"
                              : nextStopId === e.id
                                ? ["הבא", untilLabel(e.time_of_day, nowHHMM)].filter(Boolean).join(" · ")
                                : undefined
                          }
                          sortMode={sortMode}
                          setRef={(el) => { cardRefs.current[e.id] = el; }}
                          onOpenDetails={() => setDetailsFor(e)}
                          onEdit={() => setEditEntry(e)}
                          missingLocation={missingLocation(e)}
                          onUpdateLocation={() => setEditLocationEntry(e)}
                          recById={recById}
                        />

                      </div>
                    );
                  })}
                </div>
              </SortableContext>
            </DndContext>
          </div>

          {/* Bottom action row — search takes the remaining width, add sits beside it */}
          <div
            className="day-quick-add sticky bottom-0 bg-card border-t border-border px-3 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] flex items-center gap-2"
            style={{ minHeight: 56, paddingBottom: "max(0.375rem, env(safe-area-inset-bottom))", paddingTop: "0.375rem" }}
          >
            <div className="flex-1 min-w-0 [&_input]:!h-11 [&_input]:!rounded-[22px] [&_input]:!text-base">
              <PlacesSearch
                key={`quick-${entries.length}`}
                placeholder="חיפוש מהיר בגוגל..."
                nearby={isTripToday ? { recs: allRecs, above: true } : undefined}
                area={searchArea}
                onSelect={(place) => { if (assertOnline()) quickAdd.mutate(place); }}
              />
            </div>
            <button
              type="button"
              onClick={openPicker}
              aria-label="הוספת מקום או פעילות"
              className="shrink-0 h-12 w-12 rounded-full bg-[color:var(--accent)] text-white shadow-sm flex items-center justify-center min-h-0 active:scale-95 transition-transform motion-reduce:transition-none"
            >
              <Plus size={24} />
            </button>
          </div>

        </div>
      )}

      {/* Full-screen day map (?view=map), over the list. Below BottomSheet (z 1000), like StopMapSheet. */}
      {mapOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`מפת יום ${day.day_number}`}
          dir="rtl"
          data-day-map
          onKeyDown={(ev) => {
            if (ev.key !== "Escape") return;
            if (selectedStopId || selectedSegment || selectedNearbyId) { setSelectedStopId(null); setSelectedSegment(null); setSelectedNearbyId(null); }
            else closeMap();
          }}
          className="fixed inset-0 z-[900] flex flex-col bg-surface text-foreground"
        >
          <header className="flex shrink-0 items-center gap-1 border-b border-border bg-surface px-2 pt-[env(safe-area-inset-top)]">
            <button ref={mapCloseRef} type="button" onClick={closeMap} aria-label="סגור מפה" data-day-map-close
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full">
              <X size={20} />
            </button>
            <button type="button" disabled={!previousDay} onClick={() => previousDay && showMapDay(previousDay.id)}
              aria-label={previousDay ? `יום קודם — יום ${previousDay.day_number}` : "יום קודם"}
              className="flex h-12 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground disabled:opacity-30">
              <ChevronRight size={20} aria-hidden="true" />
            </button>
            <div className="min-w-0 flex-1 truncate text-center text-[15px] font-semibold">
              יום {day.day_number} <span className="text-[12px] font-normal text-muted-foreground">· {hebWeekday(day.date)}, {hebDate(day.date)}</span>
            </div>
            <button type="button" disabled={!nextDay} onClick={() => nextDay && showMapDay(nextDay.id)}
              aria-label={nextDay ? `יום הבא — יום ${nextDay.day_number}` : "יום הבא"}
              className="flex h-12 w-11 shrink-0 items-center justify-center rounded-full text-muted-foreground disabled:opacity-30">
              <ChevronRight size={20} className="rotate-180" aria-hidden="true" />
            </button>
            <span className="w-12 shrink-0" aria-hidden />
          </header>
          {/* --map-card-h lifts the OpenStreetMap / Carto credit above the bar or card. */}
          <div
            className="relative min-h-0 flex-1 [&_.leaflet-bottom]:!bottom-[var(--map-card-h)]"
            style={{ ["--map-card-h" as string]: `${overlayH}px` } as React.CSSProperties}
          >
            {isLoading ? (
              <MapSkeleton />
            ) : mapStops.length > 0 || nearbyResult?.anchorKind === "hotel" ? (
              <ClientOnly>
              <Suspense fallback={<MapSkeleton />}>
              <DayMap
                key={dayId}
                fullScreen
                stops={mapStops}
                plan={mapPlan}
                distanceToId={nextStopId}
                onDistance={setNextDistance}
                highlightId={selectedStopId}
                segmentIds={selectedSegment}
                bottomPadding={mapBottomPad}
                onPinTap={(id) => { setSelectedSegment(null); setSelectedNearbyId(null); setSelectedStopId(id); }}
                {...(nearbyPins
                  ? {
                      nearby: nearbyPins,
                      nearbyAnchor: nearbyResult?.anchorKind === "hotel" && nearbyResult.anchors[0]
                        ? { lat: nearbyResult.anchors[0].lat, lng: nearbyResult.anchors[0].lng, title: nearbyResult.anchors[0].title }
                        : null,
                      selectedNearbyId,
                      onNearbyTap: (id: string) => { setSelectedStopId(null); setSelectedSegment(null); setSelectedNearbyId(id); },
                    }
                  : {})}
              />
              </Suspense>
              </ClientOnly>
            ) : (
              <div className="w-full h-full bg-muted/40 flex flex-col items-center justify-center text-center gap-2 px-6">
                <MapIcon size={28} className="text-muted-foreground" />
                <div className="text-sm text-muted-foreground">אין תחנות עם מיקום להצגה במפה</div>
                <div className="text-[11px] text-muted-foreground">התחנות ללא מיקום נשארות ברשימת המסלול.</div>
              </div>
            )}

            {/* Nearby saved recommendations — third button of the stack, count on it */}
            <button
              type="button"
              aria-pressed={showNearby}
              aria-label={showNearby ? "הסתרת המלצות באזור" : "הצגת המלצות באזור"}
              onClick={() => setShowNearby((v) => !v)}
              className={
                "absolute right-3 z-[500] flex h-11 w-11 items-center justify-center rounded-full border shadow-[0_2px_8px_rgba(0,0,0,0.25)] " +
                (showNearby ? "border-transparent bg-[#6C63FF] text-white" : "border-black/15 bg-white text-[#6C63FF]")
              }
              style={{ bottom: Math.max(16, mapBottomPad + 8) + 2 * 52 }}
            >
              <Star size={18} aria-hidden />
              {nearbyResult && nearbyResult.items.length > 0 && (
                <span className="absolute -left-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border border-white bg-[#C8432E] px-1 text-[11px] font-bold tabular-nums text-white">
                  {nearbyResult.items.length}
                </span>
              )}
            </button>
            {nearbyResult && nearbyResult.items.length === 0 && (
              <div className="absolute left-3 top-3 z-[500] max-w-[70%] rounded-full border border-border bg-card/95 px-3 py-1.5 text-[12px] text-muted-foreground shadow-sm" role="status" dir="rtl">
                {nearbyResult.anchorKind === "none"
                  ? "אין תחנות עם מיקום ביום הזה"
                  : `אין המלצות שמורות עד ${DAY_NEARBY_RECS_KM} ק״מ${nearbyResult.anchorKind === "hotel" ? " מהמלון" : ""}`}
              </div>
            )}

            {/* A selected segment's line is a driving estimate — label it plainly. */}
            {selectedSegment && !selectedEntry && (
              <div
                className="absolute left-3 z-[500] text-[10px] text-muted-foreground bg-card/90 border border-border rounded-full py-1 px-2.5"
                style={{ bottom: `calc(var(--map-card-h) + 26px)` }}
                dir="rtl"
              >
                מסלול נהיגה משוער
              </div>
            )}

            {/* Selected stop card */}
            {selectedEntry && (
              <MapStopCard
                cardRef={overlayRef}
                entry={selectedEntry}
                pinIndex={stopIndexById[selectedEntry.id] ?? null}
                onClose={() => setSelectedStopId(null)}
                onEdit={() => setEditEntry(selectedEntry)}
                onMore={() => setDetailsFor(selectedEntry)}
              />
            )}

            {/* Selected nearby recommendation card */}
            {!selectedEntry && !selectedSegment && selectedNearby && (
              <NearbyRecCard
                cardRef={overlayRef}
                item={selectedNearby}
                adding={addNearby.isPending}
                onAdd={() => addNearbyToDay(selectedNearby.rec)}
                onClose={() => setSelectedNearbyId(null)}
              />
            )}

            {/* Selected segment card */}
            {!selectedEntry && selectedSegment && (() => {
              const from = entries.find((e) => e.id === selectedSegment.fromId);
              const to = entries.find((e) => e.id === selectedSegment.toId);
              const a = from ? coordsOf(from) : null;
              const b = to ? coordsOf(to) : null;
              if (!from || !to) return null;
              return (
                <div
                  ref={overlayRef}
                  className="absolute inset-x-0 bottom-0 z-[600] bg-card border-t border-border rounded-t-2xl px-4 pt-3 shadow-lg"
                  style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
                  dir="rtl"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold">אפשרויות הגעה</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedSegment(null)}
                      aria-label="סגור"
                      className="w-9 h-9 -mt-1 rounded-full flex items-center justify-center text-muted-foreground shrink-0"
                    >
                      <X size={16} />
                    </button>
                  </div>
                  <div className="pt-2 overflow-y-auto overscroll-contain" style={{ maxHeight: "38dvh" }}>
                    {a && b ? (
                      <SegmentOptions a={a} b={b} from={from} to={to} isJapan={isJapan} city={day.city_label ?? ""} />
                    ) : (
                      <div className="text-[12px] text-muted-foreground pb-2">
                        לאחת התחנות אין מיקום שמור, ולכן אי אפשר להציג את המעבר במפה או לפתוח ניווט.
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Day's stops, collapsed to one line; a selected stop / place / segment card takes its place */}
            {!selectedEntry && !selectedSegment && !selectedNearby && entries.length > 0 && (
              <DayMapStopsBar
                key={`bar-${dayId}`}
                barRef={overlayRef}
                rows={entries.map((e, i) => ({
                  id: e.id, number: i + 1, title: e.title, time: e.time_of_day, state: nowStateOf(e.id), located: stopIndexById[e.id] != null,
                }))}
                nextNote={nextStopId ? untilLabel(entries.find((e) => e.id === nextStopId)?.time_of_day, nowHHMM) : null}
                nextDistance={nextDistance}
                onPick={(row) => {
                  if (row.located) setSelectedStopId(row.id);
                  else setDetailsForId(row.id);
                }}
              />
            )}
          </div>
        </div>
      )}

      {/* Arrival options for a segment (list mode) */}
      <BottomSheet
        open={!!segmentSheet}
        onOpenChange={(o) => !o && setSegmentSheet(null)}
        title="אפשרויות הגעה"
      >
        {segmentEntries?.from && segmentEntries.to && (() => {
          const a = coordsOf(segmentEntries.from!);
          const b = coordsOf(segmentEntries.to!);
          if (!a || !b) {
            const ea = endpointOf(segmentEntries.from!);
            const eb = endpointOf(segmentEntries.to!);
            if (!ea || !eb) return null;
            return <div className="pb-3" dir="rtl"><TextSegmentOptions a={ea} b={eb} from={segmentEntries.from!} to={segmentEntries.to!} /></div>;
          }
          return (
            <div className="pb-3" dir="rtl">

              <SegmentOptions
                a={a}
                b={b}
                from={segmentEntries.from!}
                to={segmentEntries.to!}
                isJapan={isJapan}
                city={day.city_label ?? ""}
              />
            </div>
          );
        })()}
      </BottomSheet>





      <BottomSheet open={pickerOpen} onOpenChange={setPickerOpen} title={entryType ? undefined : "בחר סוג פעילות"}>
        {!entryType ? (
          <div className="grid grid-cols-2 gap-3 pt-2 pb-4">
            {ENTRY_TYPES.map((t) => {
              const tint = TYPE_COLOR[t.type] ?? "var(--accent)";
              return (
                <button key={t.type} onClick={() => setEntryType(t.type as EntryType)}
                  className="flex flex-col items-center justify-center gap-3 py-6 rounded-2xl border border-border bg-background active:scale-[0.98] transition-transform"
                  style={{ background: `color-mix(in oklab, ${tint} 8%, transparent)` }}>
                  <CategoryIcon category={t.type} size={52} />
                  <span className="text-sm font-medium">{t.label}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <EntryForm
            key={entryType}
            dayId={day.id}
            entryType={entryType}
            defaultOrder={entries.length}
            searchArea={searchArea}
            onDone={() => { setEntryType(null); setPickerOpen(false); }}
            onBack={() => setEntryType(null)}
          />
        )}
      </BottomSheet>

      <BottomSheet open={!!editEntry} onOpenChange={(o) => !o && setEditEntry(null)} title="ערוך פריט">
        {editEntry && (
          <EntryForm
            key={editEntry.id}
            dayId={day.id}
            entryType={editEntry.entry_type as EntryType}
            defaultOrder={editEntry.display_order}
            existing={editEntry}
            searchArea={searchArea}
            onDone={() => setEditEntry(null)}
          />
        )}
      </BottomSheet>

      <BottomSheet
        open={!!editLocationEntry}
        onOpenChange={(o) => !o && setEditLocationEntry(null)}
        title={editLocationEntry ? `עדכן מיקום — ${editLocationEntry.title}` : undefined}
      >
        {editLocationEntry && (
          <div className="pt-2 pb-2">
            <PlacesSearch
              nearby={isTripToday ? { recs: allRecs, allowHere: true } : undefined}
              area={searchArea}
              onSelect={(place) => {
                if (assertOnline()) updateEntryLocation.mutate({ entry: editLocationEntry, place });
              }}
            />
          </div>
        )}
      </BottomSheet>

      {/* Quick note sheet */}
      <BottomSheet open={noteOpen} onOpenChange={setNoteOpen} title="הערה מהירה">
        {noteOpen && (
          <EntryForm
            key="quick-note"
            dayId={day.id}
            entryType="note"
            defaultOrder={entries.length}
            onDone={() => setNoteOpen(false)}
          />
        )}
      </BottomSheet>

      {/* Navigate-to sheet */}
      <BottomSheet open={navigateOpen} onOpenChange={setNavigateOpen} title="נווט אל">
        {navigateOpen && (
          <NavigateToForm
            pending={addNavigate.isPending}
            nearby={isTripToday ? { recs: allRecs } : undefined}
            area={searchArea}
            onSubmit={(place, note) => addNavigate.mutate({ place, note })}
          />
        )}
      </BottomSheet>

      {/* Entry details sheet */}
      <BottomSheet
        open={!!detailsFor}
        onOpenChange={(o) => { if (!o) { setDetailsFor(null); setUnlinkedFrom(null); } }}
        title={detailsFor?.title}
      >
        {detailsFor && (
          <EntryDetails
            entry={detailsFor}
            dayId={dayId}
            onEdit={() => { setEditEntry(detailsFor); setDetailsFor(null); }}
            onUpdateLocation={() => { setEditLocationEntry(detailsFor); setDetailsFor(null); }}
            onMove={() => { setMovingEntry(detailsFor); setDetailsFor(null); }}
            onDelete={async () => {
              const target = detailsFor;
              if (!(await askConfirm(deleteConfirmOpts(`למחוק את ${target.title}?`, "אפשר לבטל מיד אחרי המחיקה.")))) return;
              if (!assertOnline()) return;
              del.mutate(target.id);
              setDetailsFor(null);
            }}
            onClose={() => setDetailsFor(null)}
            recById={recById}
            visitPlan={detailsVisitPlan}
            onVisit={(plan) => void handleStopVisit(detailsFor, plan)}
            linkConflict={detailsLinkConflict}
            onUnlink={() => unlinkDetailsStop(detailsFor)}
            unlinkedRecName={
              unlinkedFrom && unlinkedFrom.entryId === detailsFor.id && !detailsFor.linked_recommendation_id
                ? unlinkedFrom.name
                : null
            }
            onRelink={relinkDetailsStop}
            onArrival={() => { setArrivalForId(detailsFor.id); setDetailsFor(null); }}
            nearby={detailsNearby && allRecsLoaded ? detailsNearby : null}
            nearbyInDay={dayLinkedRecIds}
            addingNearby={addNearby.isPending}
            onAddNearby={addNearbyToDay}
            onShowOnMap={() => { setMapStopId(detailsFor.id); setDetailsFor(null); }}
          />
        )}
      </BottomSheet>

      {mapStop && (
        <StopMapSheet
          key={mapStop.id}
          stop={mapStop}
          dayId={dayId}
          recs={allRecs}
          recsLoaded={allRecsLoaded}
          dayRecIds={dayEntryRecIds}
          onClose={() => {
            // Back to the stop's details sheet (fresh row, so its nearby list reflects additions).
            const back = entries.find((x) => x.id === mapStop.id) ?? null;
            setMapStopId(null);
            setDetailsFor(back);
          }}
        />
      )}

      {arrivalTarget && (
        <ArrivalSheet
          key={arrivalTarget.id}
          target={arrivalTarget}
          stops={arrivalStops}
          hotel={arrivalHotel}
          isJapan={isJapan}
          onClose={() => {
            // Back to the stop's details sheet, like "מפה והמלצות סביב".
            const back = entries.find((x) => x.id === arrivalTarget.id) ?? null;
            setArrivalForId(null);
            setDetailsFor(back);
          }}
        />
      )}

      {/* Move to another day sheet */}
      <BottomSheet
        open={!!movingEntry}
        onOpenChange={(o) => !o && setMovingEntry(null)}
        title={movingEntry ? `העבר את ${movingEntry.title} ליום...` : ""}
      >
        {movingEntry && (
          <div className="pt-1 pb-4 space-y-1.5" dir="rtl">
            {days.map((d) => {
              const isCurrent = d.id === dayId;
              return (
                <button
                  key={d.id}
                  type="button"
                  disabled={isCurrent || moveEntry.isPending}
                  onClick={() => moveEntry.mutate({ entryId: movingEntry.id, toDayId: d.id })}
                  className={
                    "w-full h-[52px] px-3 rounded-xl border border-border bg-card flex items-center justify-between gap-2 text-right text-sm min-h-0 " +
                    (isCurrent ? "opacity-50 pointer-events-none" : "hover:bg-muted/50 active:bg-muted")
                  }
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="font-semibold shrink-0">יום {d.day_number}</span>
                    <span className="text-muted-foreground text-[12px] shrink-0">·</span>
                    <span className="text-[12px] text-muted-foreground shrink-0">{hebWeekdayShort(d.date)}</span>
                    <span className="text-muted-foreground text-[12px] shrink-0">·</span>
                    <span className="text-[12px] shrink-0">{hebDate(d.date)}</span>
                    {d.city_label && (
                      <>
                        <span className="text-muted-foreground text-[12px] shrink-0">·</span>
                        <span className="text-[12px] text-muted-foreground truncate"><bdi>{d.city_label}</bdi></span>
                      </>
                    )}
                  </span>
                  {isCurrent && (
                    <span className="text-[11px] text-muted-foreground shrink-0">(היום הנוכחי)</span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </BottomSheet>


      {discoverVisible && (
        <DiscoverSheet
          open={discoverOpen}
          onOpenChange={setDiscoverOpen}
          defaultCity={cityFromLabel(day.city_label)}
          dayId={dayId}
          dayNumber={days.findIndex((d) => d.id === dayId) + 1 || null}
          onAddToDay={addSavedRecsToDay}
        />
      )}

      {/* Day map sheet */}
      <ExportAISheet
        open={exportOpen}
        onOpenChange={setExportOpen}
        title="🤖 ייצא את היום ל-AI"
        subtitle="קבל ניתוח מקצועי של היום הזה"
        queryKey={["ai-export-day", dayId, baseCurrency]}
        generate={() => generateDayAIPrompt(tripId, dayId, baseCurrency)}
        chips={(st) => [
          `יום ${day?.day_number ?? ""}`.trim(),
          `${st.entryCount} פעילויות`,
          st.hotelCount ? "מלון ✓" : "ללא מלון",
        ]}
      />

      <DaySnapshotsSheet
        open={snapshotsOpen}
        onOpenChange={setSnapshotsOpen}
        dayId={dayId}
        tripId={tripId}
      />



      {day && (
        <ImportAISheet
          open={importOpen}
          onOpenChange={setImportOpen}
          tripId={tripId}
          mode="day"
          fixedDayNumber={day.day_number}
          getPrompt={() => generateDayAIPrompt(tripId, dayId, baseCurrency).then((r) => r.prompt)}
          days={[{
            id: day.id,
            day_number: day.day_number,
            date: day.date,
            city_label: day.city_label,
          }]}
        />
      )}

      <BottomSheet open={moreOpen} onOpenChange={setMoreOpen} title="פעולות נוספות">
        <div className="flex flex-col gap-2 pb-2">
          {[
            { icon: <span className="text-base">🔗</span>, label: "שיתוף היום", onClick: () => setShareOpen(true) },
            ...(discoverVisible && hasAnyEntries ? [{ icon: <Compass size={16} />, label: "השראה למקומות", onClick: () => setDiscoverOpen(true) }] : []),
            { icon: <span className="text-base">📝</span>, label: "הערה מהירה", onClick: () => setNoteOpen(true) },
            { icon: <span className="text-base">🧭</span>, label: "נווט אל", onClick: () => setNavigateOpen(true) },
            { icon: <Sparkles size={16} />, label: "ייצא ל-AI", onClick: () => setExportOpen(true) },
            { icon: <Download size={16} />, label: "ייבא מ-AI", onClick: () => setImportOpen(true) },
            { icon: <History size={16} />, label: "גרסאות ונקודות שחזור", onClick: () => setSnapshotsOpen(true) },
          ].map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={() => { setMoreOpen(false); a.onClick(); }}
              className="w-full flex items-center gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-right text-sm text-foreground"
            >
              <span className="text-muted-foreground">{a.icon}</span>
              <span className="flex-1">{a.label}</span>
              <ChevronRight size={16} className="text-muted-foreground rotate-180" />
            </button>
          ))}
        </div>
      </BottomSheet>

      <DayShareSheet open={shareOpen} onOpenChange={setShareOpen} day={day} entries={entries} />

      {ratingSheet}
      {choiceDialog}
      {confirmDialog}
      {cityGuard.dialog}




      <BottomSheet open={showOptimizePreview} onOpenChange={setShowOptimizePreview} title="סדר מסלול מוצע">
        <div className="day-order-preview">
        <div className="text-[12px] text-muted-foreground mb-3">
          חיסכון של ~{optimize.savedMinutes} דקות נסיעה ·{" "}
          <span dir="ltr" className="tabular-nums">{optimize.currentDistKm} ק״מ → {optimize.optimalDistKm} ק״מ</span>
        </div>
        <div className="flex flex-col pb-3">
          {optimize.optimalOrder.map((entry, idx) => {
            const oldPos = entries.findIndex((e) => e.id === entry.id);
            const moved = oldPos !== -1 && oldPos !== idx;
            return (
              <div key={entry.id} className="day-order-row flex items-center gap-2.5 py-2 border-b border-border/60 last:border-b-0">
                <span className="w-6 h-6 rounded-full bg-muted text-foreground text-[11px] font-medium flex items-center justify-center shrink-0 tabular-nums">
                  {idx + 1}
                </span>
                {entry.photo_url ? (
                  <img src={entry.photo_url} alt="" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} onLoad={(e) => { e.currentTarget.style.visibility = "visible"; }} className="w-9 h-9 rounded-lg object-cover shrink-0" />
                ) : (
                  <span className="w-9 h-9 rounded-lg bg-muted/60 flex items-center justify-center text-[16px] shrink-0">
                    {entryIcon(entry, 36)}
                  </span>
                )}
                <span className="day-order-title flex-1 min-w-0 text-[13px] truncate"><bdi>{entry.title}</bdi></span>
                {moved && (
                  <span className="text-[10px] bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 px-2 py-0.5 rounded-full shrink-0">
                    ↕ היה מקום {oldPos + 1}
                  </span>
                )}
              </div>
            );
          })}
        </div>
        <div className="sticky bottom-0 bg-card pt-2 pb-1 flex flex-col gap-2">
          <button
            type="button"
            disabled={applyOptimalOrder.isPending}
            className="day-order-confirm w-full h-12 rounded-xl bg-accent text-white text-[14px] font-medium disabled:opacity-50"
            onClick={() => {
              // Offline: say so and stop (no success toast after it).
              if (!assertOnline()) return;
              applyOptimalOrder.mutate(optimize.optimalOrder);
            }}
          >
            {applyOptimalOrder.isPending ? "מעדכן…" : "✅ אשר ועדכן סדר"}
          </button>
          <button
            type="button"
            className="w-full h-10 text-[13px] text-muted-foreground"
            onClick={() => setShowOptimizePreview(false)}
          >
            ביטול
          </button>
        </div>
        </div>
      </BottomSheet>

    </div>
  );
}

/** Compact segment row in the list: air distance + entry into arrival options. */
function SegmentRow({
  onOpen,
  onShowOnMap,
  km,
}: {
  onOpen: () => void;
  onShowOnMap?: () => void;
  km?: number | null;
}) {
  const label = km != null
    ? <>מרחק אווירי <span dir="ltr" className="tabular-nums">{fmtDistance(km)}</span></>
    : <>אפשרויות הגעה ›</>;
  return (
    <div className="day-segment relative flex items-center" dir="rtl">
      {/* Bridge tie — visually connects the bridge to the timeline rail (display only) */}
      <span
        aria-hidden
        className="pointer-events-none absolute top-1/2 -translate-y-1/2 right-[8px] w-[22px]"
        style={{ borderTop: "2px solid var(--terracotta-soft)" }}
      />
      <div
        className="flex-1 flex items-center justify-between gap-2 flex-nowrap min-w-0 rounded-2xl pe-1"
        style={{
          background: "color-mix(in oklab, var(--accent) 8%, var(--background))",
          paddingInlineStart: 8,
        }}
      >
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onOpen(); }}
          onPointerDown={(e) => e.stopPropagation()}
          className="min-w-0 h-[26px] px-2 rounded-full text-[12px] font-medium inline-flex items-center gap-1 transition-colors truncate"
          style={{
            background: "color-mix(in oklab, var(--accent) 14%, var(--card))",
            color: "var(--accent)",
          }}
        >
          {label}
        </button>
        {onShowOnMap && <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onShowOnMap(); }}
          onPointerDown={(e) => e.stopPropagation()}
          aria-label="הצג מעבר במפה"
          className="shrink-0 w-11 h-11 -my-[9px] rounded-full inline-flex items-center justify-center transition-colors"
          style={{
            background: "transparent",
            color: "var(--accent)",
          }}
        >
          <MapIcon size={14} />
        </button>}
      </div>
    </div>
  );
}

/** Directions by saved place name when a stop has no coordinates. Opens Google Maps; no distance estimate. */
function TextSegmentOptions({ a, b, from, to }: { a: DayEndpoint; b: DayEndpoint; from: EntryRow; to: EntryRow }) {
  const rowCls = "w-full min-h-11 rounded-xl border border-border bg-card text-[13px] flex items-center gap-2 px-3";
  return (
    <div className="flex flex-col gap-2" dir="rtl">
      <div className="rounded-xl bg-[color:var(--surface-2)] px-3 py-2 text-[12px] leading-tight">
        <div className="flex gap-1.5"><span className="text-muted-foreground shrink-0">מ־</span><span className="min-w-0 break-words font-medium">{from.title}</span></div>
        <div className="flex gap-1.5 mt-1"><span className="text-muted-foreground shrink-0">אל־</span><span className="min-w-0 break-words font-medium">{to.title}</span></div>
      </div>
      <a href={endpointDirectionsUrl(a, b, "walking")} target="_blank" rel="noopener noreferrer" className={rowCls}>
        <Footprints size={16} className="shrink-0 text-[color:var(--accent)]" />
        <span className="flex-1 min-w-0 truncate">הליכה ב‑Google Maps</span>
        <ExternalLink size={12} className="shrink-0 text-muted-foreground" />
      </a>
      <a href={endpointDirectionsUrl(a, b, "transit")} target="_blank" rel="noopener noreferrer" className={rowCls}>
        <Bus size={16} className="shrink-0 text-[color:var(--accent)]" />
        <span className="flex-1 min-w-0 truncate">תחבורה ציבורית ב‑Google Maps</span>
        <ExternalLink size={12} className="shrink-0 text-muted-foreground" />
      </a>
      <a href={rome2rioUrl(a.kind === "text" ? a.query : placeName(from), b.kind === "text" ? b.query : placeName(to))} target="_blank" rel="noopener noreferrer" className={rowCls + " !min-h-10 !text-[12px]"}>
        <MapIcon size={15} className="shrink-0 text-muted-foreground" />
        <span className="flex-1 min-w-0 truncate">Rome2Rio</span>
        <ExternalLink size={12} className="shrink-0 text-muted-foreground" />
      </a>
      <div className="text-[11px] text-muted-foreground">לפחות לתחנה אחת שמור רק שם מקום, ולכן אין הערכת מרחק; Google Maps יאתר את המקום לפי השם.</div>
    </div>
  );
}

/**
 * Arrival options for a segment. These are external links only — they do not
 * change the day's order, and they do not change the route line drawn on the map.
 */
function SegmentOptions({
  a,
  b,
  from,
  to,
  isJapan,
  city,
}: {
  a: { lat: number; lng: number };
  b: { lat: number; lng: number };
  from: EntryRow;
  to: EntryRow;
  isJapan?: boolean;
  city?: string;
}) {
  const km = haversine({ lat: a.lat, lon: a.lng }, { lat: b.lat, lon: b.lng });
  const base = `https://www.google.com/maps/dir/?api=1&origin=${a.lat},${a.lng}&destination=${b.lat},${b.lng}`;
  const fromName = placeName(from, city);
  const toName = placeName(to, city);
  const hasNames = fromName && toName;
  const [showMore, setShowMore] = useState(false);

  const rowCls =
    "w-full min-h-11 rounded-xl border border-border bg-card text-[13px] flex items-center gap-2 px-3";

  return (
    <div className="flex flex-col gap-2" dir="rtl">
      {/* Explicit origin / destination — no arrows to misread in mixed scripts */}
      <div className="rounded-xl bg-[color:var(--surface-2)] px-3 py-2 text-[12px] leading-tight">
        <div className="flex gap-1.5">
          <span className="text-muted-foreground shrink-0">מ־</span>
          <span className="min-w-0 break-words font-medium">{from.title}</span>
        </div>
        <div className="flex gap-1.5 mt-1">
          <span className="text-muted-foreground shrink-0">אל־</span>
          <span className="min-w-0 break-words font-medium">{to.title}</span>
        </div>
      </div>

      <a href={`${base}&travelmode=walking`} target="_blank" rel="noopener noreferrer" className={rowCls}>
        <Footprints size={16} className="shrink-0 text-[color:var(--accent)]" />
        <span className="flex-1 min-w-0 truncate">הליכה ב‑Google Maps</span>
        <ExternalLink size={12} className="shrink-0 text-muted-foreground" />
      </a>
      <a href={`${base}&travelmode=transit`} target="_blank" rel="noopener noreferrer" className={rowCls}>
        <Bus size={16} className="shrink-0 text-[color:var(--accent)]" />
        <span className="flex-1 min-w-0 truncate">תחבורה ציבורית ב‑Google Maps</span>
        <ExternalLink size={12} className="shrink-0 text-muted-foreground" />
      </a>

      <div className="text-[11px] text-muted-foreground pt-0.5">שירותי תכנון נסיעה</div>
      <a
        href={hasNames ? rome2rioUrl(fromName, toName) : `https://www.rome2rio.com/map/${a.lat},${a.lng}/${b.lat},${b.lng}`}
        target="_blank"
        rel="noopener noreferrer"
        className={rowCls + " !min-h-10 !text-[12px]"}
      >
        <MapIcon size={15} className="shrink-0 text-muted-foreground" />
        <span className="flex-1 min-w-0 truncate">Rome2Rio</span>
        <ExternalLink size={12} className="shrink-0 text-muted-foreground" />
      </a>
      {isJapan && (
        <a href={navitimeUrl(a, b, fromName, toName)} target="_blank" rel="noopener noreferrer" className={rowCls + " !min-h-10 !text-[12px]"}>
          <TrainFront size={15} className="shrink-0 text-muted-foreground" />
          <span className="flex-1 min-w-0 truncate">NAVITIME</span>
          <ExternalLink size={12} className="shrink-0 text-muted-foreground" />
        </a>
      )}

      <button
        type="button"
        onClick={() => setShowMore((v) => !v)}
        aria-expanded={showMore}
        className="min-h-10 text-[11px] text-muted-foreground inline-flex items-center gap-1 self-start"
      >
        פרטים נוספים
        <ChevronRight size={12} className={showMore ? "-rotate-90" : "rotate-180"} />
      </button>
      {showMore && (
        <div className="text-[11px] text-muted-foreground -mt-1 pb-1">
          מרחק אווירי <span dir="ltr" className="tabular-nums">{fmtDistance(km)}</span> — קו ישר בין התחנות, לא אורך מסלול ולא זמן הגעה.
        </div>
      )}
    </div>
  );
}







function SortableEntry({
  entry, sequenceNumber, highlighted, nowState, nowLabel, setRef, onOpenDetails, sortMode, hintHandle, recById, isLast,
  missingLocation: noLocation, onUpdateLocation,
}: {
  entry: EntryRow;
  isLast?: boolean;
  nextTime?: string | null;
  sequenceNumber: number;
  highlighted: boolean;
  /** Today only: the current stop, the next one, or one whose time has passed (dimmed, still tappable). */
  nowState?: "now" | "next" | "past";
  /** Chip text for the current / next stop. */
  nowLabel?: string;
  setRef: (el: HTMLDivElement | null) => void;
  onOpenDetails: () => void;
  onEdit: () => void;
  /** An attraction / food / lodging stop with no location: shows "חסר מיקום", which opens "עדכן מיקום". */
  missingLocation?: boolean;
  onUpdateLocation?: () => void;
  sortMode?: boolean;
  hintHandle?: boolean;
  recById?: Record<string, { status: string; rating: number | null }>;
}) {


  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: entry.id });
  const tint = TYPE_COLOR[entry.entry_type] ?? "var(--chart-6)";
  const style: React.CSSProperties & { "--stop-tint": string } = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.6 : 1,
    "--stop-tint": tint,
  };
  const pinColor = TYPE_PIN_COLOR[entry.entry_type] ?? "#6C63FF";
  const defaultIcon = TYPE_ICON[entry.entry_type];
  const icon = defaultIcon && isDefaultCategoryEmoji(entry.icon_emoji, [defaultIcon, "📍"])
    ? <CategoryIcon category={entry.entry_type} size={34} className="day-stop-icon" />
    : entryIcon(entry, 34);
  const typeLabel = ENTRY_TYPES.find((t) => t.type === entry.entry_type)?.label ?? null;
  const isLinked = !!entry.linked_recommendation_id;
  const linkedRec = entry.linked_recommendation_id ? recById?.[entry.linked_recommendation_id] : undefined;
  const isVisited = linkedRec?.status === "visited";
  const [photoFailed, setPhotoFailed] = useState(false);
  const showThumb = !!entry.photo_url && !photoFailed;


  const [pulse, setPulse] = useState(!!hintHandle);
  useEffect(() => {
    if (!hintHandle) return;
    const t = setTimeout(() => setPulse(false), 2000);
    return () => clearTimeout(t);
  }, [hintHandle]);

  return (
    <div ref={(el) => { setNodeRef(el); setRef(el); }} style={style} dir="rtl" data-now={nowState} className="day-stop relative flex items-stretch gap-2">
      {/* Timeline rail (right in RTL) — narrow, content gets the width */}
      <div className="day-stop-rail w-[36px] shrink-0 relative flex flex-col items-center pt-2 pointer-events-none">
        {!isLast && (
          <div
            className="absolute right-1/2 translate-x-1/2 top-[30px] bottom-[-10px] w-0"
            style={{ borderRight: "2px solid var(--terracotta-soft)" }}
            aria-hidden
          />
        )}
        <span
          aria-label={`תחנה ${sequenceNumber}`}
          className="relative w-[22px] h-[22px] rounded-full bg-muted text-foreground text-[11px] font-semibold flex items-center justify-center tabular-nums"
        >
          {sequenceNumber}
        </span>
      </div>

      <motion.div
        role="button"
        tabIndex={0}
        onClick={onOpenDetails}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpenDetails(); } }}
        animate={highlighted ? { boxShadow: `0 0 0 2px ${pinColor}` } : { boxShadow: "0 0 0 0px transparent" }}
        transition={{ duration: 0.35 }}
        className="day-stop-card relative flex-1 min-w-0 bg-card rounded-2xl cursor-pointer p-2.5"
        style={{ border: "1px solid var(--border)" }}
        data-current={nowState === "now" ? "true" : undefined}
        aria-current={nowState === "now" ? "time" : undefined}
      >
        {nowLabel && <span className="day-stop-now-chip">{nowLabel}</span>}
        <div className="flex items-center gap-2.5">
          {/* Drag handle — only in sort mode */}
          {sortMode && (
            <button
              type="button"
              {...attributes}
              {...listeners}
              onClick={(e) => e.stopPropagation()}
              aria-label="גרור לשינוי סדר"
              className={
                "shrink-0 w-8 h-8 -mr-1 flex items-center justify-center rounded-md touch-none cursor-grab active:cursor-grabbing " +
                "text-[color:var(--accent)] bg-[color:var(--surface-2)] " +
                (pulse ? "animate-pulse" : "")
              }
            >
              <GripVertical size={16} />
            </button>
          )}

          {/* Thumbnail or small type icon */}
          {showThumb ? (
            <img
              src={entry.photo_url ?? undefined}
              alt=""
              loading="lazy"
              onError={() => setPhotoFailed(true)}
              className="w-[34px] h-[34px] rounded-lg object-cover shrink-0"
            />
          ) : typeof icon === "string" ? (
            <div
              className="day-stop-icon w-[34px] h-[34px] rounded-lg flex items-center justify-center text-[18px] shrink-0"
              style={{ background: `color-mix(in oklab, ${tint} 14%, var(--surface-2))` }}
            >
              {icon}
            </div>
          ) : (
            icon
          )}

          <div className="flex-1 min-w-0">
            <div className="flex items-start gap-1.5 flex-wrap">
              <span className="entry-title text-[15px] font-semibold leading-snug text-right break-words"><bdi>{entry.title}</bdi>{nowState === "past" && <span className="sr-only"> (השעה עברה)</span>}</span>
              {isVisited && (
                <>
                  <span className="inline-flex w-2 h-2 mt-1.5 rounded-full shrink-0" style={{ background: "#10B981" }} title="ביקרתם כאן" />
                  {typeof linkedRec?.rating === "number" && (
                    <span className="text-[11px] font-medium text-[color:var(--accent)]">★{linkedRec.rating}</span>
                  )}
                </>
              )}
              {isLinked && !isVisited && (
                <span title="מסונכרן עם המלצות" className="inline-flex mt-1 text-[color:var(--accent-3)] shrink-0">
                  <Link2 size={12} aria-label="מסונכרן עם המלצות" />
                </span>
              )}
            </div>

            {/* Meta — may wrap to two lines */}
            <div className="day-stop-meta mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-muted-foreground">
              <span className={"shrink-0 " + (entry.time_of_day ? "font-bold text-foreground tabular-nums" : "")} dir={entry.time_of_day ? "ltr" : undefined}>
                {entry.time_of_day || "ללא שעה"}
              </span>
              {typeLabel && <><span aria-hidden>·</span><span className="shrink-0">{typeLabel}</span></>}
              {entry.location_name && (
                <>
                  <span aria-hidden>·</span>
                  <span className="min-w-0 truncate"><bdi>{entry.location_name}</bdi></span>
                </>
              )}
              {noLocation && onUpdateLocation && (
                <button
                  type="button"
                  data-testid="stop-missing-location"
                  onClick={(ev) => { ev.stopPropagation(); onUpdateLocation(); }}
                  onKeyDown={(ev) => ev.stopPropagation()}
                  className="shrink-0 min-h-6 h-auto px-2 rounded-full border border-[color:var(--accent)]/40 bg-[color:var(--accent)]/10 text-[11px] font-medium text-[color:var(--accent)] inline-flex items-center gap-1"
                >
                  <MapIcon size={11} aria-hidden /> חסר מיקום
                </button>
              )}
            </div>

          </div>
        </div>
      </motion.div>
    </div>
  );
}


function EntryDetails({
  entry, dayId, onEdit, onUpdateLocation, onMove, onDelete, onClose, recById, visitPlan, onVisit, onArrival,
  nearby, nearbyInDay, addingNearby, onAddNearby, onShowOnMap, linkConflict, onUnlink, unlinkedRecName, onRelink,
}: {
  entry: EntryRow;
  dayId: string;
  onEdit: () => void;
  onUpdateLocation: () => void;
  onMove: () => void;
  onDelete: () => void;
  onClose: () => void;
  recById?: Record<string, { name: string; status: string; rating: number | null; city: string | null; notes: string | null; google_rating: number | null; google_maps_url: string | null; photo_url: string | null }>;
  /** The stop names another place than its linked recommendation (linkedRecNameConflict). */
  linkConflict?: boolean;
  /** "נתק המלצה" for a linked stop. */
  onUnlink?: () => void;
  /** Just unlinked in this sheet: the recommendation's name, and its "בטל". */
  unlinkedRecName?: string | null;
  onRelink?: () => void;
  /** "היינו כאן" path (stopVisitPlan); kind "none" hides the button. */
  visitPlan?: StopVisitPlan<VisitableRec>;
  onVisit?: (plan: StopVisitPlan<VisitableRec>) => void;
  /** "איך מגיעים לכאן": shown only when the stop resolves to a point. */
  onArrival?: () => void;
  /** Saved recommendations near this stop; null hides the section (note, no location, still loading). */
  nearby?: NearbyRec<Tables<"recommendations">>[] | null;
  nearbyInDay?: Set<string>;
  addingNearby?: boolean;
  onAddNearby?: (rec: Tables<"recommendations">) => void;
  /** "הצג במפה": shown only when the stop resolves to a location (own, linked rec, or tonight's hotel). */
  onShowOnMap?: () => void;
}) {

  const qc = useQueryClient();
  const [editingTime, setEditingTime] = useState(false);
  const [timeDraft, setTimeDraft] = useState(entry.time_of_day ?? "");
  // A different stop resets the editor; the draft is taken from the live time when editing starts.
  useEffect(() => { setTimeDraft(entry.time_of_day ?? ""); setEditingTime(false); }, [entry.id]);
  const startEditTime = () => { setTimeDraft(entry.time_of_day ?? ""); setEditingTime(true); };
  const [savingTime, setSavingTime] = useState(false);
  const timeGuard = useEmptiedGuard();
  // An open time editor with a changed value guards the sheet against closing.
  useSheetDirty(editingTime && timeDraft.trim() !== (entry.time_of_day ?? ""));
  async function saveTime() {
    const v = timeDraft.trim() || null;
    const before = entry.time_of_day ?? null;
    if (v === before) { setEditingTime(false); return; }
    // Removing a set time asks first.
    if (!(await timeGuard.check(emptiedFields({ time_of_day: before }, { time_of_day: v })))) return;
    if (!assertOnline()) return;
    setSavingTime(true);
    const entryId = entry.id;
    const refresh = () => {
      qc.invalidateQueries({ queryKey: dayEntriesKey(dayId) });
      qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
    };
    // Optimistic: the new time, and the day's new order by time (withTimeEdit uses the same
    // planResortByTime as resortDayByTime), show at once in the sheet and the list.
    const rollback = setDayEntriesOptimistic<EntryRow>(qc, dayId, (rows) => withTimeEdit(rows, entryId, v));
    setEditingTime(false);
    let res: Awaited<ReturnType<typeof updateWithUndo>>;
    try {
      res = await updateWithUndo("day_entries", entryId, { time_of_day: before }, { time_of_day: v });
    } catch (e) {
      rollback();
      setTimeDraft(v ?? "");
      setEditingTime(true);
      toast.error(`השעה לא נשמרה: ${e instanceof Error ? e.message : (e as { message?: string })?.message ?? "שגיאה"}`);
      refresh();
      setSavingTime(false);
      return;
    }
    await resortAfterTimeEdit(dayId, entryId, before, v);
    refresh();
    setSavingTime(false);
    // The sheet stays open, so its own "בטל" row (SheetUndoBar) carries the undo too.
    showUndoToast("⏰ שעה עודכנה", async () => {
      const undoRollback = setDayEntriesOptimistic<EntryRow>(qc, dayId, (rows) => withTimeEdit(rows, entryId, before));
      try {
        await res.undo();
      } catch (e) {
        undoRollback();
        refresh();
        throw e;
      }
      await resortAfterTimeEdit(dayId, entryId, v, before);
    }, { onUndone: refresh });
  }
  const tint = TYPE_COLOR[entry.entry_type] ?? "var(--chart-6)";
  const pinColor = TYPE_PIN_COLOR[entry.entry_type] ?? "#6C63FF";
  const icon = entryIcon(entry, 56);
  const smallIcon = entryIcon(entry, 18);
  const typeLabel = ENTRY_TYPES.find((t) => t.type === entry.entry_type)?.label ?? entry.entry_type;
  const coords = coordsOf(entry);
  const hasCoords = coords != null;
  // Point read from a saved recommendation the stop names (no own point, no link): the stop can
  // still get its own location, so "עדכן מיקום" stays offered next to the map actions.
  const borrowedFrom = hasCoords && !resolveDayLocation(entry) && !entry.linked_recommendation_id && !entry.linked_hotel_id
    ? (entry.linked_location as { name?: string | null; hotel_name?: string | null } | null | undefined)
    : null;
  const borrowedName = borrowedFrom?.name ?? borrowedFrom?.hotel_name ?? null;
  const mapHref = coords
    ? mapsSearchUrl(coords.lat, coords.lng)
    : entry.google_maps_url;

  const linkedRec = entry.linked_recommendation_id ? recById?.[entry.linked_recommendation_id] : undefined;
  const isVisited = linkedRec?.status === "visited";
  // Always available (not tied to the time of day). Same link as the home Live Now card:
  // resolved coordinates first, else the saved Maps link, else a search by the place name.
  const navigateHref = entry.entry_type !== "note" || hasCoords
    ? navigationHref({
        title: entry.location_name?.trim() || entry.title,
        latitude: coords?.lat ?? null,
        longitude: coords?.lng ?? null,
        google_maps_url: entry.google_maps_url,
      })
    : null;

  return (
    <div className="pt-1 pb-4 space-y-4" dir="rtl">
      {timeGuard.dialog}
      {/* Media */}
      {entry.photo_url ? (
        <img
          src={entry.photo_url}
          alt=""
          onError={(e) => { e.currentTarget.style.visibility = "hidden"; }}
          onLoad={(e) => { e.currentTarget.style.visibility = "visible"; }}
          className="w-full h-44 rounded-xl object-cover"
        />
      ) : (
        <div
          className="w-full h-32 rounded-xl flex items-center justify-center text-5xl"
          style={{ background: `color-mix(in oklab, ${tint} 14%, var(--surface-2))` }}
        >
          {icon}
        </div>
      )}

      {/* Meta row */}
      <div className="flex items-center gap-2 flex-wrap">
        <span
          className="inline-flex items-center gap-1.5 text-[12px] font-medium px-2 py-1 rounded-full text-white"
          style={{ background: pinColor }}
        >
          <span>{smallIcon}</span>
          <span>{typeLabel}</span>
        </span>
        {editingTime ? (
          <span className="inline-flex items-center gap-1">
            <input
              type="time"
              value={timeDraft}
              onChange={(e) => setTimeDraft(e.target.value)}
              dir="ltr"
              autoFocus
              className="text-[12px] font-semibold tabular-nums px-2 py-1 rounded-full bg-muted text-foreground border border-border outline-none"
            />
            <button
              type="button"
              onClick={saveTime}
              disabled={savingTime}
              className="w-11 h-11 rounded-full bg-[color:var(--accent)] text-white flex items-center justify-center disabled:opacity-60"
              aria-label="שמור שעה"
            >
              <Check size={14} />
            </button>
            <button
              type="button"
              onClick={() => { setTimeDraft(entry.time_of_day ?? ""); setEditingTime(false); }}
              className="w-11 h-11 rounded-full bg-muted text-foreground flex items-center justify-center"
              aria-label="בטל"
            >
              <X size={14} />
            </button>
          </span>
        ) : entry.time_of_day ? (
          <button
            type="button"
            onClick={startEditTime}
            className="inline-flex items-center text-[12px] font-semibold tabular-nums px-2 py-1 rounded-full bg-muted text-foreground hover:bg-muted/70"
            dir="ltr"
            aria-label="ערוך שעה"
          >
            {entry.time_of_day}
          </button>
        ) : (
          <button
            type="button"
            onClick={startEditTime}
            className="inline-flex items-center text-[12px] text-[color:var(--accent)] hover:underline"
          >
            + הוסף שעה
          </button>
        )}
      </div>
      {entry.linked_recommendation_id && onUnlink && (
        <StopRecLinkRow recName={linkedRec?.name ?? null} conflict={!!linkConflict} onUnlink={onUnlink} />
      )}
      {!entry.linked_recommendation_id && unlinkedRecName != null && onRelink && (
        <StopRecUnlinkedRow recName={unlinkedRecName} onUndo={onRelink} />
      )}

      {/* Location */}
      {entry.location_name && (
        mapHref ? (
          <a
            href={mapHref}
            target="_blank"
            rel="noreferrer"
            className="flex items-start gap-2 text-[13px] text-foreground hover:text-[color:var(--accent)]"
          >
            <span>📍</span>
            <span className="flex-1 min-w-0" dir="ltr">{entry.location_name}</span>
            <ExternalLink size={14} className="mt-0.5 opacity-60 shrink-0" />
          </a>
        ) : (
          <div className="flex items-start gap-2 text-[13px] text-muted-foreground">
            <span>📍</span>
            <span className="flex-1 min-w-0" dir="ltr">{entry.location_name}</span>
          </div>
        )
      )}

      {/* Description */}
      {entry.description && (
        <div className="text-[14px] leading-relaxed text-foreground whitespace-pre-line break-words">
          {entry.description}
        </div>
      )}

      {/* Linked recommendation info */}
      {linkedRec && (
        <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-1.5">
          <div className="text-[11px] font-medium text-muted-foreground">
            {isVisited ? "✅ ביקרתם כאן" : "⭐ מתוך ההמלצות שלך"}
            {linkConflict && <> · <bdi>{linkedRec.name}</bdi></>}
          </div>
          <div className="flex items-center gap-2 flex-wrap text-[12px]">
            {typeof linkedRec.google_rating === "number" && (
              <span className="font-semibold">★ {linkedRec.google_rating.toFixed(1)}</span>
            )}
            {typeof linkedRec.rating === "number" && (
              <span className="font-semibold text-[color:var(--accent)]">★ {linkedRec.rating} שלך</span>
            )}
            {linkedRec.city && <span className="text-muted-foreground">· {linkedRec.city}</span>}
          </div>
          {linkedRec.notes && (
            <div className="text-[13px] text-foreground whitespace-pre-line">{linkedRec.notes}</div>
          )}
        </div>
      )}

      {!hasCoords && entry.entry_type !== "note" && !entry.location_name && (
        <div className="text-[12px] text-muted-foreground italic">אין מיקום שמור לפריט זה</div>
      )}

      {/* Actions */}
      <div className="pt-2 border-t border-border grid grid-cols-2 gap-2">
        {visitPlan && visitPlan.kind !== "none" && onVisit && (
          visitPlan.visited ? (
            <button
              type="button"
              onClick={() => onVisit(visitPlan)}
              aria-label="ביקרתם · עריכת דירוג"
              data-stop-visited
              className="col-span-2 h-12 rounded-xl bg-[color:var(--accent)]/15 text-[color:var(--accent)] font-medium text-[15px] flex items-center justify-center gap-2 mb-1"
            >
              ביקרתם ✓
              {typeof visitPlan.rec.rating === "number" && ` · ★${visitPlan.rec.rating}`}
              <span className="text-[13px] font-normal opacity-80">· עריכת דירוג</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onVisit(visitPlan)}
              data-stop-visit={visitPlan.kind}
              className="col-span-2 h-12 rounded-xl bg-[color:var(--accent)] text-white font-semibold text-[15px] flex items-center justify-center gap-2 mb-1"
            >
              📍 היינו כאן!
            </button>
          )
        )}
        {hasCoords && onShowOnMap && (
          <button
            type="button"
            onClick={onShowOnMap}
            className={`${navigateHref ? "" : "col-span-2 "}h-11 rounded-lg border border-[color:var(--accent)]/40 bg-background text-[color:var(--accent)] font-medium flex items-center justify-center gap-2 text-sm min-h-0`}
            data-show-stop-on-map
          >
            <MapIcon size={15} /> מפה והמלצות סביב
          </button>
        )}
        {navigateHref && (
          <a
            href={navigateHref}
            target="_blank"
            rel="noreferrer"
            onClick={onClose}
            className={`${hasCoords && onShowOnMap ? "" : "col-span-2 "}h-11 rounded-lg border border-[color:var(--accent)]/40 bg-[color:var(--accent)]/10 text-[color:var(--accent)] font-medium flex items-center justify-center gap-2 text-sm min-h-0`}
          >
            <Navigation size={15} /> נווט ליעד
          </a>
        )}
        {hasCoords && onArrival && (
          <button
            type="button"
            onClick={onArrival}
            data-arrival-open
            className="col-span-2 h-11 rounded-lg border border-[color:var(--accent)]/40 bg-background text-[color:var(--accent)] font-medium flex items-center justify-center gap-2 text-sm min-h-0"
          >
            <Footprints size={15} /> איך מגיעים לכאן
          </button>
        )}
        <button
          onClick={onEdit}
          className="h-11 rounded-lg border border-border bg-background flex items-center justify-center gap-2 text-sm min-h-0"
        >
          <Pencil size={14} /> ערוך
        </button>
        {mapHref ? (
          <a
            href={mapHref}
            target="_blank"
            rel="noreferrer"
            onClick={onClose}
            className="h-11 rounded-lg border border-border bg-background flex items-center justify-center gap-2 text-sm min-h-0"
          >
            <ExternalLink size={14} /> פתח בגוגל מפות
          </a>
        ) : entry.entry_type !== "note" || entry.location_name?.trim() ? (
          <button
            onClick={onUpdateLocation}
            className="h-11 rounded-lg border border-border bg-background flex items-center justify-center gap-2 text-sm min-h-0"
          >
            <MapIcon size={14} /> עדכן מיקום
          </button>
        ) : (
          <span />
        )}
        {borrowedFrom && (
          <button
            onClick={onUpdateLocation}
            className="col-span-2 h-11 rounded-lg border border-border bg-background flex items-center justify-center gap-2 text-sm min-h-0"
            data-update-borrowed-location
          >
            <MapIcon size={14} /> עדכן מיקום
          </button>
        )}
        {borrowedName && (
          <p className="col-span-2 -mt-1 text-[11px] text-muted-foreground text-center" data-borrowed-location-note>
            המיקום לפי <bdi>{borrowedName}</bdi> · לא נשמר בתחנה
          </p>
        )}
        <button
          onClick={onMove}
          className="col-span-2 h-11 rounded-lg border border-border bg-background flex items-center justify-center gap-2 text-sm min-h-0"
        >
          📅 העבר ליום אחר
        </button>
        <button
          onClick={onDelete}
          className="col-span-2 h-11 rounded-lg border border-[color:var(--accent-2)]/40 text-[color:var(--accent-2)] flex items-center justify-center gap-2 text-sm min-h-0"
        >
          <Trash2 size={14} /> מחק
        </button>

      </div>

      {nearby && (
        <StopNearbyRecsSection
          items={nearby}
          inDay={nearbyInDay}
          adding={!!addingNearby}
          onAdd={onAddNearby}
        />
      )}
    </div>
  );
}

/** "Nearby recommendations" inside the stop details sheet: up to five saved recs around the stop. */
function StopNearbyRecsSection({
  items,
  inDay,
  adding,
  onAdd,
}: {
  items: NearbyRec<Tables<"recommendations">>[];
  inDay?: Set<string>;
  adding: boolean;
  onAdd?: (rec: Tables<"recommendations">) => void;
}) {
  return (
    <section
      className="pt-3 border-t border-border space-y-2"
      aria-label="המלצות קרובות"
      data-stop-nearby-recs
    >
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-[14px] font-semibold">המלצות קרובות</h3>
        <span className="text-[11px] text-muted-foreground">עד {DAY_NEARBY_RECS_KM} ק״מ</span>
      </div>
      {items.length === 0 ? (
        <p className="text-[12px] text-muted-foreground" data-stop-nearby-empty>
          אין המלצות שמורות עד {DAY_NEARBY_RECS_KM} ק״מ מהתחנה
        </p>
      ) : (
        <ul className="space-y-2">
          {items.map(({ rec, point, km }) => {
            const typeLabel =
              rec.type === "food" ? "אוכל" : rec.type === "hotel" ? "לינה" : "אטרקציה";
            const already = inDay?.has(rec.id) ?? false;
            return (
              <li
                key={rec.id}
                className="rounded-xl border border-border bg-card p-3"
                data-stop-nearby-item
              >
                <div className="flex items-start gap-3">
                  <span
                    className="w-10 h-10 rounded-lg border-2 border-dashed border-border bg-[color:var(--surface-2)] flex items-center justify-center text-[19px] shrink-0"
                    aria-hidden
                  >
                    {recTypeIcon(rec.type)}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="text-[14px] font-semibold truncate">
                      <bdi>{rec.name}</bdi>
                    </div>
                    <div className="text-[12px] text-muted-foreground truncate">
                      {typeLabel} · {fmtDistance(km)} מהתחנה
                    </div>
                    <RecDescription key={rec.id} text={rec.notes} />
                  </div>
                </div>
                <div className="flex items-center gap-2 pt-2">
                  <a
                    href={navigationHref({
                      title: rec.name,
                      latitude: point.lat,
                      longitude: point.lng,
                      google_maps_url: rec.google_maps_url,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 min-h-11 rounded-xl border border-border bg-card text-[13px] inline-flex items-center justify-center gap-1.5"
                  >
                    <Navigation size={14} /> נווט
                  </a>
                  <MarkVisitedButton
                    recId={rec.id}
                    className="flex-1 min-h-11 rounded-xl border border-border bg-card text-[13px] inline-flex items-center justify-center gap-1.5"
                  />
                  <button
                    type="button"
                    onClick={() => onAdd?.(rec)}
                    disabled={adding || already || !onAdd}
                    className="flex-1 min-h-11 rounded-xl bg-[color:var(--accent)] text-white text-[13px] font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
                  >
                    {already ? (
                      <>
                        <Check size={14} /> ביום הזה
                      </>
                    ) : (
                      <>
                        <Plus size={14} /> הוסף ליום
                      </>
                    )}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function NavigateToForm({
  pending,
  nearby,
  area,
  onSubmit,
}: {
  pending: boolean;
  nearby?: NearbyOption;
  area?: SearchArea | null;
  onSubmit: (place: SelectedPlace | null, note: string) => void;
}) {
  const [place, setPlace] = useState<SelectedPlace | null>(null);
  const [note, setNote] = useState("");
  const canSubmit = (!!place || note.trim().length > 0) && !pending;
  return (
    <div className="pt-2 pb-4 space-y-3" dir="rtl">
      <div>
        <label className="block text-[12px] text-muted-foreground mb-1">חיפוש כתובת / מקום בגוגל מפות</label>
        {place ? (
          <div className="flex items-start gap-2 p-2 rounded-lg border border-border bg-muted/40">
            <span className="text-lg">📍</span>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium truncate"><bdi>{place.name}</bdi></div>
              <div className="text-[11px] text-muted-foreground truncate"><bdi>{place.address}</bdi></div>
            </div>
            <button
              type="button"
              onClick={() => setPlace(null)}
              className="text-[11px] text-muted-foreground underline min-h-0"
            >
              נקה
            </button>
          </div>
        ) : (
          <PlacesSearch onSelect={(p) => setPlace(p)} placeholder="חפש כתובת או מקום..." nearby={nearby} area={area} />
        )}
      </div>

      <div>
        <label className="block text-[12px] text-muted-foreground mb-1">טקסט חופשי (אופציונלי)</label>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={3}
          placeholder="למשל: לאסוף מזוודות בדרך"
          className="w-full rounded-lg bg-background border border-input px-3 py-2 text-sm outline-none focus:border-[color:var(--accent)]"
        />
      </div>

      <button
        type="button"
        disabled={!canSubmit}
        onClick={() => onSubmit(place, note)}
        className="w-full h-11 rounded-lg bg-[color:var(--accent)] text-white font-semibold text-sm disabled:opacity-50 min-h-0"
      >
        {pending ? "מוסיף..." : "הוסף למסלול"}
      </button>
    </div>
  );
}


function EmptyDay({ onAdd, onPickSaved, onDiscover }: { onAdd: () => void; onPickSaved?: () => void; onDiscover?: () => void }) {
  return (
    <div className="text-center py-8 space-y-4 flex flex-col items-center" dir="rtl">
      <svg viewBox="0 0 96 96" width="72" height="72" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" className="text-[color:var(--accent)]">
        <path d="M48 22c-9 0-16 7-16 16 0 12 16 26 16 26s16-14 16-26c0-9-7-16-16-16z" />
        <circle cx="48" cy="38" r="5" />
        <path d="M22 74h52" />
      </svg>
      <div className="space-y-1">
        <div className="text-[17px] font-semibold">איך מתחילים את היום?</div>
        <div className="text-[12px] text-muted-foreground max-w-[280px]">מקום אחד שמסקרן אתכם הוא התחלה טובה.</div>
      </div>
      <button
        onClick={onAdd}
        className="w-full max-w-[320px] min-h-12 px-6 rounded-2xl bg-[color:var(--accent)] text-white font-medium inline-flex items-center justify-center gap-2"
      >
        <Plus size={18} /> הוספת מקום או פעילות
      </button>
      {onPickSaved && (
        <button
          onClick={onPickSaved}
          className="w-full max-w-[320px] min-h-12 px-4 rounded-xl border border-border bg-card text-[13px] inline-flex items-center justify-between"
        >
          <span className="inline-flex items-center gap-2">בחירה מהמקומות ששמרתם</span>
          <ChevronRight size={16} className="text-muted-foreground" />
        </button>
      )}
      {onDiscover && (
        <div
          className="w-full max-w-[320px] rounded-2xl border border-[color:var(--accent)]/30 p-3.5 text-right space-y-2"
          style={{ background: "color-mix(in oklab, var(--accent) 6%, var(--card))" }}
        >
          <div className="text-[13px] font-medium">אין עדיין כלום ביום הזה. רוצים השראה?</div>
          <div className="text-[11px] text-muted-foreground">נמצא מקומות מומלצים לפי היעד של היום.</div>
          <button
            onClick={onDiscover}
            className="w-full min-h-11 rounded-xl bg-[color:var(--accent)] text-white text-[13px] inline-flex items-center justify-center gap-2"
          >
            <Compass size={16} /> השראה למקומות
          </button>
        </div>
      )}
      <div className="text-[11px] text-muted-foreground pt-2">🌿 גם יום חופשי הוא חלק מהטיול.</div>
    </div>
  );
}

/** Bottom card for the stop selected on the map. */
function NearbyRecCard({
  item,
  adding,
  onAdd,
  onClose,
  cardRef,
}: {
  item: NearbyRec<Tables<"recommendations">>;
  adding: boolean;
  onAdd: () => void;
  onClose: () => void;
  cardRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const { rec, point, km, nearest } = item;
  const typeLabel = rec.type === "food" ? "אוכל" : rec.type === "hotel" ? "לינה" : "אטרקציה";
  const href = navigationHref({ title: rec.name, latitude: point.lat, longitude: point.lng, google_maps_url: rec.google_maps_url });
  return (
    <div
      ref={cardRef}
      data-nearby-card
      className="absolute inset-x-0 bottom-0 z-[600] bg-card border-t border-border rounded-t-2xl px-4 pt-3 shadow-lg"
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      dir="rtl"
    >
      <div className="flex items-start gap-3">
        <div className="w-12 h-12 rounded-xl border-2 border-dashed border-border bg-[color:var(--surface-2)] flex items-center justify-center text-[22px] shrink-0" aria-hidden>
          {recTypeIcon(rec.type)}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[15px] font-semibold truncate"><bdi>{rec.name}</bdi></div>
          <div className="text-[12px] text-muted-foreground truncate">המלצה שמורה · {typeLabel}</div>
          <div className="text-[12px] text-muted-foreground truncate">
            {fmtDistance(km)} {nearest.kind === "hotel" ? "מהמלון " : "מ־"}<bdi>{nearest.title}</bdi>
          </div>
          <RecDescription key={rec.id} text={rec.notes} />
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="סגור כרטיס"
          className="w-9 h-9 -mt-1 rounded-full flex items-center justify-center text-muted-foreground shrink-0"
        >
          <X size={16} />
        </button>
      </div>
      <div className="flex items-center gap-2 pt-3">
        <button
          type="button"
          onClick={onAdd}
          disabled={adding}
          className="flex-1 min-h-11 rounded-xl bg-[color:var(--accent)] text-white text-[13px] font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
        >
          <Plus size={14} /> הוסף ליום הזה
        </button>
        <MarkVisitedButton
          recId={rec.id}
          className="min-h-11 px-3 rounded-xl border border-border bg-card text-[13px] inline-flex items-center gap-1.5"
        />
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="min-h-11 px-4 rounded-xl border border-border bg-card text-[13px] inline-flex items-center gap-1.5"
        >
          <Navigation size={14} /> נווט
        </a>
      </div>
    </div>
  );
}

function MapStopCard({
  entry,
  pinIndex,
  onClose,
  onEdit,
  onMore,
  cardRef,
}: {
  entry: EntryRow;
  pinIndex: number | null;
  onClose: () => void;
  onEdit: () => void;
  onMore: () => void;
  cardRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const coords = coordsOf(entry);
  const icon = entryIcon(entry, 48);
  return (
    <div
      ref={cardRef}
      className="day-map-stop absolute inset-x-0 bottom-0 z-[600] bg-card border-t border-border rounded-t-2xl px-4 pt-3 shadow-lg"
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
      dir="rtl"
    >
      <div className="flex items-start gap-3">
        {entry.photo_url ? (
          <img
            src={entry.photo_url}
            alt=""
            onError={(e) => { e.currentTarget.style.display = "none"; }}
            className="w-[76px] h-[64px] rounded-xl object-cover shrink-0"
          />
        ) : (
          <div className="w-[76px] h-[64px] rounded-xl bg-[color:var(--surface-2)] flex items-center justify-center text-[24px] shrink-0">
            {icon}
          </div>
        )}
        <div className="flex-1 min-w-0">
          <div className="day-map-title text-[15px] font-semibold truncate">
            {pinIndex != null ? `${pinIndex} · ` : ""}<bdi>{entry.title}</bdi>
          </div>
          <div className="text-[12px] text-muted-foreground truncate">
            {[ENTRY_TYPES.find((t) => t.type === entry.entry_type)?.label, entry.time_of_day].filter(Boolean).join(" · ")}
          </div>
          {entry.location_name && (
            <div className="text-[11px] text-muted-foreground truncate"><bdi>{entry.location_name}</bdi></div>
          )}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="סגור כרטיס"
          className="w-9 h-9 -mt-1 rounded-full flex items-center justify-center text-muted-foreground shrink-0"
        >
          <X size={16} />
        </button>
      </div>

      <div className="flex items-center gap-2 pt-3">
        <button
          type="button"
          onClick={onEdit}
          className="flex-1 min-h-11 rounded-xl bg-[color:var(--accent)] text-white text-[13px] font-medium inline-flex items-center justify-center gap-1.5"
        >
          <Pencil size={14} /> עריכת התחנה
        </button>
        {coords && (
          <a
            href={`https://www.google.com/maps/dir/?api=1&destination=${coords.lat},${coords.lng}`}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-11 px-4 rounded-xl border border-border bg-card text-[13px] inline-flex items-center gap-1.5"
          >
            ניווט <ExternalLink size={12} />
          </a>
        )}
        <button
          type="button"
          onClick={onMore}
          aria-label="פרטי התחנה ופעולות נוספות"
          className="w-11 h-11 rounded-xl border border-border bg-card inline-flex items-center justify-center text-muted-foreground"
        >
          <MoreHorizontal size={16} />
        </button>
      </div>
    </div>
  );
}


// ─────────────────────────────────────────────────────────────────
// Entry form
// ─────────────────────────────────────────────────────────────────

function EntryForm(props: {
  dayId: string;
  entryType: EntryType;
  defaultOrder: number;
  existing?: EntryRow;
  searchArea?: SearchArea | null;
  onDone: () => void;
  onBack?: () => void;
}) {
  const { entryType } = props;
  const meta = ENTRY_TYPES.find((t) => t.type === entryType)!;
  return (
    <div className="pb-2">
      <div className="flex items-center justify-between pt-1 pb-3">
        {props.onBack ? (
          <button type="button" onClick={props.onBack} className="text-xs text-muted-foreground min-h-0 h-auto p-0">← סוג אחר</button>
        ) : <span />}
        <div className="text-lg font-medium flex items-center gap-2"><span>{meta.icon}</span>{meta.label}</div>
      </div>
      {entryType === "flight" && <FlightForm {...props} />}
      {entryType === "hotel_checkin" && <HotelEntrySection {...props} />}
      {entryType === "attraction" && <PlaceForm {...props} recType="attraction" />}
      {entryType === "food" && <PlaceForm {...props} recType="food" />}
      {entryType === "transport" && <TransportForm {...props} />}
      {entryType === "note" && <NoteForm {...props} />}
    </div>
  );
}

type EntryPayload = {
  entry_type: EntryType;
  title: string;
  description?: string | null;
  time_of_day?: string | null;
  icon_emoji?: string | null;
  location_name?: string | null;
  google_maps_url?: string | null;
  linked_recommendation_id?: string | null;
  display_order?: number;
  latitude?: number | null;
  longitude?: number | null;
  photo_url?: string | null;
};

/**
 * After a stop's time changed: resort the day by time (resortDayByTime) and say so only when
 * this stop actually moved. The time is already saved, so a failed resort is reported, not thrown.
 */
async function resortAfterTimeEdit(
  dayId: string,
  entryId: string,
  before: string | null | undefined,
  after: string | null | undefined,
): Promise<void> {
  if (timeToMinutes(before) === timeToMinutes(after)) return;
  try {
    const res = await resortDayByTime(dayId);
    if (res.moved.includes(entryId)) toast("התחנה הועברה לפי השעה");
  } catch (e) {
    toast.error(`השעה נשמרה, אבל המיון לפי שעה נכשל: ${e instanceof Error ? e.message : "שגיאה"}`);
  }
}

/**
 * Add / edit a stop. An edit writes only the fields that changed (updateWithUndo, against the
 * stored row read just before), asks first when it empties a non-empty field, and offers "בטל"
 * that puts back exactly the previous values. Render `dialog` inside the form.
 */
function useUpsert(dayId: string, existing?: EntryRow) {
  const qc = useQueryClient();
  const existingId = existing?.id;
  const emptied = useEmptiedGuard();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["day-entries", dayId] });
    qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
    qc.invalidateQueries({ queryKey: ["recs"] });
  };
  const mut = useMutation({
    mutationFn: async (payload: EntryPayload) => {
      if (existingId) {
        const { data: before, error: readErr } = await supabase
          .from("day_entries")
          .select("*")
          .eq("id", existingId)
          .maybeSingle();
        if (readErr) throw readErr;
        if (!before) throw new Error("הפריט כבר לא קיים");
        const res = await updateWithUndo("day_entries", existingId, before, payload);
        // Only a real time change resorts the day.
        const timeBefore = before.time_of_day ?? null;
        const timeAfter = res.keys.includes("time_of_day") ? payload.time_of_day ?? null : timeBefore;
        if (timeAfter !== timeBefore) await resortAfterTimeEdit(dayId, existingId, timeBefore, timeAfter);
        return { res, timeBefore, timeAfter };
      }
      // New stops are placed by time; the form's display_order is ignored here.
      const { display_order: _ignored, ...row } = payload;
      await insertDayEntry({ day_id: dayId, ...row });
      return null;
    },
    onSuccess: (out) => {
      refresh();
      if (!existingId || !out) {
        toast.success("נוסף");
        return;
      }
      if (!out.res.changed) {
        toast.success("נשמר");
        return;
      }
      const { res, timeBefore, timeAfter } = out;
      showUndoToast("נשמר", async () => {
        await res.undo();
        if (timeAfter !== timeBefore) await resortAfterTimeEdit(dayId, existingId, timeAfter, timeBefore);
      }, { onUndone: refresh });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  /** Save: when the edit empties a non-empty field, ask first ("חזור לעריכה" is the default). */
  const submit = async (payload: EntryPayload, onDone: () => void) => {
    if (existing) {
      const keys = emptiedFields(existing, diffPatch(existing, payload).patch);
      if (!(await emptied.check(keys))) return;
    }
    mut.mutate(payload, { onSuccess: onDone });
  };
  return { submit, isPending: mut.isPending, dialog: emptied.dialog };
}

function L({ children }: { children: React.ReactNode }) {
  return <label className="text-xs text-muted-foreground">{children}</label>;
}
const inputCls = "w-full mt-1 rounded-lg bg-background border border-input px-3 h-11 outline-none focus:border-[color:var(--accent)]";
const textareaCls = "w-full mt-1 rounded-lg bg-background border border-input px-3 py-2 min-h-[70px] outline-none focus:border-[color:var(--accent)]";
const btnCls = "w-full h-12 rounded-xl bg-[color:var(--accent)] text-white font-medium disabled:opacity-50";

type CoordState = "idle" | "loading" | "found" | "failed";

function CoordStatus({ status }: { status: CoordState }) {
  if (status === "idle") return null;
  if (status === "loading") {
    return (
      <div className="text-[11px] text-muted-foreground mt-1 flex items-center gap-1">
        <span className="inline-block w-1.5 h-1.5 rounded-full bg-muted-foreground animate-pulse" />
        🔍 מזהה מיקום...
      </div>
    );
  }
  if (status === "found") {
    return <div className="text-[11px] text-[color:var(--accent-3)] mt-1">✅ מיקום זוהה</div>;
  }
  return (
    <div className="text-[11px] text-[color:var(--accent-2)] mt-1">
      ⚠️ לא זוהה מיקום — נסה להעתיק את הלינק המלא (Share → Copy link, לא Short URL)
    </div>
  );
}

function useResolveMapsUrl(initial: { lat: number; lng: number } | null = null) {
  const resolveFn = useServerFn(resolveMapsUrl);
  const [status, setStatus] = useState<CoordState>(initial ? "found" : "idle");
  const [resolved, setResolved] = useState<{ lat: number; lng: number } | null>(initial);
  const seq = useRef(0);
  const pending = useRef<Promise<{ lat: number; lng: number } | null> | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reset = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setStatus("idle");
    setResolved(null);
    pending.current = null;
  }, []);

  const runResolve = useCallback(async (url: string): Promise<{ lat: number; lng: number } | null> => {
    const trimmed = url.trim();
    if (!trimmed) { setStatus("idle"); setResolved(null); return null; }

    const local = parseLatLngFromMapsUrl(trimmed);
    if (local) {
      setStatus("found");
      setResolved(local);
      return local;
    }

    let host = "";
    try { host = new URL(trimmed).hostname.toLowerCase(); } catch {
      setStatus("failed");
      setResolved(null);
      return null;
    }
    const isShort = host === "maps.app.goo.gl" || host === "goo.gl" || host.endsWith(".app.goo.gl");
    if (!isShort) {
      setStatus("failed");
      setResolved(null);
      return null;
    }

    const my = ++seq.current;
    setStatus("loading");
    const task = (async () => {
      try {
        const r = await resolveFn({ data: { url: trimmed } });
        if (my !== seq.current) return null;
        if (r) {
          const c = { lat: r.lat, lng: r.lng };
          setResolved(c);
          setStatus("found");
          return c;
        }
        setResolved(null);
        setStatus("failed");
        return null;
      } catch {
        if (my === seq.current) { setResolved(null); setStatus("failed"); }
        return null;
      }
    })();
    pending.current = task;
    return task;
  }, [resolveFn]);

  const tryResolve = useCallback((url: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    return runResolve(url);
  }, [runResolve]);

  const scheduleDebounced = useCallback((url: string) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    setStatus("idle");
    debounceRef.current = setTimeout(() => { void runResolve(url); }, 800);
  }, [runResolve]);

  const awaitPending = useCallback(async () => {
    if (pending.current) return pending.current;
    return null;
  }, []);

  return { status, resolved, tryResolve, scheduleDebounced, reset, awaitPending };
}

type BaseFormProps = {
  dayId: string;
  defaultOrder: number;
  existing?: EntryRow;
  searchArea?: SearchArea | null;
  onDone: () => void;
};

const FLIGHT_KEYS = ["מוצא", "יעד", "נחיתה", "הערות"];
function flightDescription(origin: string, destination: string, arrive: string, notes: string): string {
  return [
    origin && `מוצא: ${origin}`,
    destination && `יעד: ${destination}`,
    arrive && `נחיתה: ${arrive}`,
    notes && `הערות: ${notes}`,
  ].filter(Boolean).join("\n");
}
const flightTitle = (flight: string, origin: string, destination: string) => `${flight} ${origin}→${destination}`.trim();

function FlightForm({ dayId, defaultOrder, existing, onDone }: BaseFormProps) {
  // Every line of the stored description is shown: text outside the "key: value" format (an AI
  // import) goes to the notes box instead of being dropped, and the flight field gets the whole
  // title unless it ends with the route.
  const [initial] = useState(() => {
    const p = parseDescFields(existing?.description, FLIGHT_KEYS);
    const origin = p.fields["מוצא"];
    const destination = p.fields["יעד"];
    return {
      flight: flightNumberFromTitle(existing?.title, origin, destination),
      origin, destination,
      depart: existing?.time_of_day ?? "",
      arrive: p.fields["נחיתה"],
      notes: notesWithExtra(p),
    };
  });
  const [flight, setFlight] = useState(initial.flight);
  const [origin, setOrigin] = useState(initial.origin);
  const [destination, setDestination] = useState(initial.destination);
  const [depart, setDepart] = useState(initial.depart);
  const [arrive, setArrive] = useState(initial.arrive);
  const [notes, setNotes] = useState(initial.notes);
  const mut = useUpsert(dayId, existing);
  useFormDirty({ flight, origin, destination, depart, arrive, notes });
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      if (!assertOnline()) return;
      // Title and description are rebuilt only from fields the user changed; otherwise the
      // stored text stays exactly as it was.
      const title = keepUnlessChanged(
        flightTitle(initial.flight, initial.origin, initial.destination),
        flightTitle(flight, origin, destination),
        existing?.title ?? "",
      );
      const description = keepUnlessChanged(
        flightDescription(initial.origin, initial.destination, initial.arrive, initial.notes),
        flightDescription(origin, destination, arrive, notes),
        existing?.description ?? "",
      );
      void mut.submit({
        entry_type: "flight", title: title || flight || "טיסה",
        description: description || null, time_of_day: depart || null, icon_emoji: "✈️",
        display_order: existing?.display_order ?? defaultOrder,
      }, onDone);
    }} className="space-y-3">
      {mut.dialog}
      <div><L>מספר טיסה</L><input value={flight} onChange={(e) => setFlight(e.target.value)} dir="ltr" placeholder="LY 083" className={inputCls} /></div>
      <div className="grid grid-cols-2 gap-2">
        <div><L>מוצא</L><input value={origin} onChange={(e) => setOrigin(e.target.value)} dir="ltr" placeholder="TLV" className={inputCls} /></div>
        <div><L>יעד</L><input value={destination} onChange={(e) => setDestination(e.target.value)} dir="ltr" placeholder="NRT" className={inputCls} /></div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div><L>שעת המראה</L><input type="time" value={depart} onChange={(e) => setDepart(e.target.value)} dir="ltr" className={inputCls} /></div>
        <div><L>שעת נחיתה</L><input type="time" value={arrive} onChange={(e) => setArrive(e.target.value)} dir="ltr" className={inputCls} /></div>
      </div>
      <div><L>הערות</L><textarea value={notes} onChange={(e) => setNotes(e.target.value)} className={textareaCls} /></div>
      <button type="submit" disabled={mut.isPending} className={btnCls}>{mut.isPending ? "שומר..." : "שמור"}</button>
    </form>
  );
}


function HotelEntrySection(props: {
  dayId: string;
  entryType: EntryType;
  defaultOrder: number;
  existing?: EntryRow;
  onDone: () => void;
}) {
  const { existing, onDone } = props;
  const qc = useQueryClient();
  const { data: hotels = [] } = useHotels();
  const { data: days = [] } = useDays();
  const currentDay = days.find((d) => d.id === props.dayId);
  const currentDate = currentDay?.date ?? null;
  const [mode, setMode] = useState<"pick" | "new" | "editHotel" | "legacy">(() => {
    if (!existing) return "pick";
    if (existing.linked_hotel_id) return "editHotel";
    return "legacy";
  });
  const [pending, setPending] = useState<Hotel | null>(null);
  const [editOverride, setEditOverride] = useState<Hotel | null>(null);
  const [singleForm, setSingleForm] = useState<null | {
    type: "hotel_checkin" | "attraction";
    title: string;
    time: string;
    notes: string;
  }>(null);
  const [savingSingle, setSavingSingle] = useState(false);
  const linkedHotel = existing?.linked_hotel_id
    ? (hotels.find((h) => h.id === existing.linked_hotel_id) as Hotel | undefined)
    : undefined;
  const hotelToEdit = editOverride ?? linkedHotel;

  async function chooseHotel(h: Hotel) {
    const isWithinRange = !!(
      currentDate &&
      h.checkin_date &&
      h.checkout_date &&
      currentDate >= h.checkin_date &&
      currentDate < h.checkout_date
    );
    if (!isWithinRange) {
      setPending(h);
      setSingleForm(null);
      return;
    }
    try {
      await syncHotelToItinerary(h, days as any);
      qc.invalidateQueries({ queryKey: ["day-entries"] });
      qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
      qc.invalidateQueries({ queryKey: ["expenses"] });
      toast.success("המלון סונכרן למסלול");
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "שגיאה");
    }
  }

  function openSingleForm(h: Hotel) {
    setSingleForm({
      type: "hotel_checkin",
      title: `לינה: ${h.hotel_name}`,
      time: "20:00",
      notes: "",
    });
  }

  function switchSingleType(t: "hotel_checkin" | "attraction") {
    setSingleForm((prev) => {
      if (!prev || !pending) return prev;
      const wasDefaultTitle =
        prev.title === `לינה: ${pending.hotel_name}` || prev.title === pending.hotel_name;
      const wasDefaultTime = prev.time === "20:00" || prev.time === "09:00";
      return {
        type: t,
        title: wasDefaultTitle
          ? t === "hotel_checkin"
            ? `לינה: ${pending.hotel_name}`
            : pending.hotel_name
          : prev.title,
        time: wasDefaultTime ? (t === "hotel_checkin" ? "20:00" : "09:00") : prev.time,
        notes: prev.notes,
      };
    });
  }

  async function submitSingle() {
    if (!assertOnline()) return;
    if (!pending || !singleForm) return;
    const h = pending;
    const f = singleForm;
    setSavingSingle(true);
    try {
      await insertDayEntry({
        day_id: props.dayId,
        entry_type: f.type,
        title: f.title.trim() || h.hotel_name,
        time_of_day: f.time || null,
        description: f.notes.trim() || null,
        location_name: h.city ?? null,
        latitude: h.latitude != null ? Number(h.latitude) : null,
        longitude: h.longitude != null ? Number(h.longitude) : null,
        google_maps_url: h.google_maps_url ?? null,
        photo_url: h.photo_url ?? null,
        linked_hotel_id: f.type === "hotel_checkin" ? h.id : null,
        icon_emoji: f.type === "hotel_checkin" ? "🏨" : "📍",
      });
      qc.invalidateQueries({ queryKey: ["day-entries", props.dayId] });
      qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
      toast.success(f.type === "hotel_checkin" ? "✅ לינה נוספה ליום" : "✅ נוסף ליום");
      setSingleForm(null);
      setPending(null);
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "שגיאה");
    } finally {
      setSavingSingle(false);
    }
  }

  async function onHotelSaved(hotelId: string) {
    // Re-fetch and sync into itinerary
    const { data } = await supabase.from("hotels").select("*").eq("id", hotelId).maybeSingle();
    if (data) {
      try {
        await syncHotelToItinerary(data as any, days as any);
        qc.invalidateQueries({ queryKey: ["day-entries"] });
        qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
        qc.invalidateQueries({ queryKey: ["expenses"] });
      } catch {}
    }
    onDone();
  }

  if (mode === "editHotel" && hotelToEdit) {
    return (
      <div>
        <div className="text-xs text-muted-foreground mb-2">עריכה תעדכן גם את המסלול וההוצאות</div>
        <HotelForm existing={hotelToEdit} onDone={onDone} onSaved={onHotelSaved} />
      </div>
    );
  }

  if (mode === "new") {
    return (
      <div>
        <div className="flex items-center justify-between mb-2">
          <button type="button" onClick={() => setMode("pick")} className="text-xs text-muted-foreground">← חזור</button>
          <div className="text-sm font-medium">מלון חדש</div>
        </div>
        <HotelForm onDone={onDone} onSaved={onHotelSaved} />
      </div>
    );
  }

  if (mode === "legacy") {
    return <LodgingForm {...props} />;
  }

  // pick mode
  return (
    <>
      <div className="space-y-3">
        <button
          type="button"
          onClick={() => setMode("new")}
          className="w-full h-12 rounded-xl border-2 border-dashed border-[color:var(--accent)] text-[color:var(--accent)] font-medium"
        >
          ➕ הוסף מלון חדש
        </button>
        {hotels.length > 0 && (
          <div>
            <div className="text-xs text-muted-foreground mb-2">או בחר מלון שמור</div>
            <div className="space-y-2">
              {hotels.map((h: any) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => chooseHotel(h as Hotel)}
                  className="w-full text-right rounded-xl border border-border bg-card p-3 hover:bg-muted/40 transition-colors flex items-center gap-3"
                >
                  {h.photo_url ? (
                    <img src={h.photo_url} alt="" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} onLoad={(e) => { e.currentTarget.style.visibility = "visible"; }} className="w-12 h-12 rounded-lg object-cover shrink-0" />
                  ) : (
                    <div className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center shrink-0">🏨</div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="font-medium truncate">{h.hotel_name}</div>
                    <div className="text-xs text-muted-foreground truncate">
                      {[h.city, h.checkin_date && h.checkout_date ? `${hebDate(h.checkin_date)} – ${hebDate(h.checkout_date)}` : null].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
        {hotels.length === 0 && (
          <div className="text-xs text-muted-foreground text-center py-2">
            אין מלונות שמורים. הוסף חדש למעלה או שמור מלון בעמוד ההמלצות.
          </div>
        )}
      </div>

      <BottomSheet
        open={!!pending}
        onOpenChange={(o) => {
          if (!o) {
            setPending(null);
            setSingleForm(null);
          }
        }}
        title={
          pending
            ? singleForm
              ? `הוסף ${pending.hotel_name} ליום`
              : `🏨 ${pending.hotel_name}`
            : ""
        }
      >
        {pending && !singleForm && (
          <div>
            <div className="rounded-xl bg-muted/60 p-3 mb-4 text-sm text-muted-foreground space-y-1">
              <div>
                📅 שמור לתאריכים:{" "}
                {pending.checkin_date && pending.checkout_date
                  ? `${hebDate(pending.checkin_date)} – ${hebDate(pending.checkout_date)}`
                  : "לא הוגדרו תאריכים"}
              </div>
              <div>📅 היום במסלול: {currentDate ? hebDate(currentDate) : "—"}</div>
            </div>
            <div className="text-sm mb-3">מה תרצה לעשות?</div>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => openSingleForm(pending)}
                className="h-12 rounded-xl bg-[color:var(--accent)] text-white font-medium"
              >
                📌 רשום לינה ביום זה בלבד
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditOverride(pending);
                  setMode("editHotel");
                  setPending(null);
                  setSingleForm(null);
                }}
                className="h-11 rounded-xl bg-card border border-border"
              >
                ✏️ עדכן את תאריכי המלון
              </button>
              <button
                type="button"
                onClick={() => setPending(null)}
                className="h-10 text-muted-foreground"
              >
                ביטול
              </button>
            </div>
          </div>
        )}
        {pending && singleForm && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitSingle();
            }}
            className="space-y-4"
          >
            <div>
              <div className="text-xs text-muted-foreground mb-1.5">סוג פעילות</div>
              <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted p-1">
                <button
                  type="button"
                  onClick={() => switchSingleType("hotel_checkin")}
                  className={`h-10 rounded-lg text-sm font-medium transition-colors ${
                    singleForm.type === "hotel_checkin"
                      ? "bg-[color:var(--accent)] text-white"
                      : "text-foreground"
                  }`}
                >
                  🏨 לינה
                </button>
                <button
                  type="button"
                  onClick={() => switchSingleType("attraction")}
                  className={`h-10 rounded-lg text-sm font-medium transition-colors ${
                    singleForm.type === "attraction"
                      ? "bg-[color:var(--accent)] text-white"
                      : "text-foreground"
                  }`}
                >
                  📍 ניווט למלון
                </button>
              </div>
            </div>
            <div>
              <div className="text-xs text-muted-foreground mb-1.5">כותרת</div>
              <input
                value={singleForm.title}
                onChange={(e) =>
                  setSingleForm((p) => (p ? { ...p, title: e.target.value } : p))
                }
                className={inputCls}
              />
            </div>
            <div>
              <div className="text-xs text-muted-foreground mb-1.5">שעה (אופציונלי)</div>
              <input
                type="time"
                value={singleForm.time}
                onChange={(e) =>
                  setSingleForm((p) => (p ? { ...p, time: e.target.value } : p))
                }
                dir="ltr"
                className={inputCls}
              />
            </div>
            <div>
              <div className="text-xs text-muted-foreground mb-1.5">הערות (אופציונלי)</div>
              <input
                value={singleForm.notes}
                onChange={(e) =>
                  setSingleForm((p) => (p ? { ...p, notes: e.target.value } : p))
                }
                className={inputCls}
              />
            </div>
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="submit"
                disabled={savingSingle}
                className="h-12 rounded-xl bg-[color:var(--accent)] text-white font-medium disabled:opacity-60"
              >
                {savingSingle ? "שומר..." : "שמור"}
              </button>
              <button
                type="button"
                onClick={() => setSingleForm(null)}
                className="h-10 text-muted-foreground"
              >
                ביטול
              </button>
            </div>
          </form>
        )}
      </BottomSheet>
    </>
  );
}

const LODGING_KEYS = ["מחיר ללילה", "הזמנה", "ביטול", "הערות"];
function lodgingDescription(price: string, url: string, cancel: string, notes: string): string {
  return [
    price && `מחיר ללילה: ${price}`,
    url && `הזמנה: ${url}`,
    cancel && `ביטול: ${cancel}`,
    notes && `הערות: ${notes}`,
  ].filter(Boolean).join("\n");
}

function LodgingForm({ dayId, defaultOrder, existing, onDone }: BaseFormProps) {
  // Text outside the "key: value" lines goes to the notes box instead of being dropped.
  const [initial] = useState(() => {
    const p = parseDescFields(existing?.description, LODGING_KEYS);
    return { price: p.fields["מחיר ללילה"], url: p.fields["הזמנה"], cancel: p.fields["ביטול"], notes: notesWithExtra(p) };
  });
  const [name, setName] = useState(existing?.title ?? "");
  const [time, setTime] = useState(existing?.time_of_day ?? "");
  const [price, setPrice] = useState(initial.price);
  const [url, setUrl] = useState(initial.url);
  const [mapsUrl, setMapsUrl] = useState(existing?.google_maps_url ?? "");
  const [cancel, setCancel] = useState(initial.cancel);
  const [notes, setNotes] = useState(initial.notes);
  const mut = useUpsert(dayId, existing);
  useFormDirty({ name, time, price, url, mapsUrl, cancel, notes });
  const initialCoords = existing?.latitude != null && existing?.longitude != null
    ? { lat: Number(existing.latitude), lng: Number(existing.longitude) }
    : null;
  const [resolvedCoords, setResolvedCoords] = useState<{ lat: number; lng: number } | null>(initialCoords);
  const resolver = useResolveMapsUrl(initialCoords);
  useEffect(() => { setResolvedCoords(resolver.resolved); }, [resolver.resolved]);
  // An edit that removes the location this lodging had offers to save it as a note instead;
  // a lodging that never had one is not blocked.
  const [noLocationAsk, setNoLocationAsk] = useState(false);
  const hadLocation = !!existing && storedHadLocation(existing);
  function saveAsNote() {
    if (!assertOnline()) return;
    const body = lodgingDescription(price, url, cancel, notes);
    void mut.submit({
      entry_type: "note", title: name.trim(),
      description: body || name.trim(), time_of_day: time || null, icon_emoji: "📝",
      ...(existing ? { google_maps_url: null, linked_recommendation_id: null, latitude: null, longitude: null } : {}),
      display_order: existing?.display_order ?? defaultOrder,
    }, onDone);
  }
  return (
    <form onSubmit={async (e) => {
      e.preventDefault();
      if (!assertOnline()) return;
      if (!name.trim()) { toast.error("שם המלון חסר"); return; }
      const description = keepUnlessChanged(
        lodgingDescription(initial.price, initial.url, initial.cancel, initial.notes),
        lodgingDescription(price, url, cancel, notes),
        existing?.description ?? "",
      );
      const local = parseLatLngFromMapsUrl(mapsUrl);
      const awaited = mapsUrl && !local && !resolvedCoords
        ? await resolver.tryResolve(mapsUrl)
        : null;
      const c = local ?? resolvedCoords ?? awaited;
      const rule = locationSaveRule({
        entryType: "hotel_checkin",
        hasLocation: formHasLocation({ point: c, mapsUrl }),
        existing: existing ? { hadLocation } : null,
      });
      if (rule === "ask-note") { setNoLocationAsk(true); return; }
      void mut.submit({
        entry_type: "hotel_checkin", title: name.trim(),
        description: description || null, time_of_day: time || null, icon_emoji: "🏨",
        google_maps_url: mapsUrl || null,
        latitude: c?.lat ?? null, longitude: c?.lng ?? null,
        display_order: existing?.display_order ?? defaultOrder,
      }, onDone);
    }} className="space-y-3">
      <ChoiceDialog
        open={noLocationAsk}
        title="לא נבחר מיקום. לשמור כהערה?"
        description="לינה בלי מיקום לא תופיע כתחנה לניווט."
        onCancel={() => setNoLocationAsk(false)}
        choices={[
          { label: "שמור כהערה", primary: true, testId: "no-location-note", onSelect: () => { setNoLocationAsk(false); saveAsNote(); } },
          { label: "חזור לעריכה", testId: "no-location-back", onSelect: () => setNoLocationAsk(false) },
        ]}
      />
      {mut.dialog}
      <div><L>שם המלון</L><input value={name} onChange={(e) => setName(e.target.value)} required className={inputCls} /></div>
      <div><L>שעת צ׳ק-אין</L><input type="time" value={time} onChange={(e) => setTime(e.target.value)} dir="ltr" className={inputCls} /></div>
      <div><L>מחיר ללילה (₪)</L><input type="number" value={price} onChange={(e) => setPrice(e.target.value)} className={inputCls} /></div>
      <div><L>לינק להזמנה</L><input type="url" value={url} onChange={(e) => setUrl(e.target.value)} dir="ltr" className={inputCls} /></div>
      <div>
        <L>לינק גוגל מפות</L>
        <input
          type="url" value={mapsUrl}
          onChange={(e) => { setMapsUrl(e.target.value); resolver.scheduleDebounced(e.target.value); }}
          onBlur={(e) => { void resolver.tryResolve(e.target.value); }}
          dir="ltr" placeholder="https://maps.app.goo.gl/..." className={inputCls}
        />
        <CoordStatus status={resolver.status} />
      </div>
      <div><L>תאריך ביטול חינם</L><DateField value={cancel} onChange={setCancel} /></div>
      <div><L>הערות</L><textarea value={notes} onChange={(e) => setNotes(e.target.value)} className={textareaCls} /></div>
      <button type="submit" disabled={mut.isPending} className={btnCls}>{mut.isPending ? "שומר..." : "שמור"}</button>
    </form>
  );
}

function SavedRecsPicker({
  recType, dayId, onAdded,
}: { recType: "attraction" | "food"; dayId: string; onAdded: () => void }) {
  const qc = useQueryClient();
  const tripId = useActiveTripId();
  const { data: recs = [] } = useRecs();
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const pool = useMemo(
    () => (recs as Array<Record<string, unknown>>).filter((r) => r.type === recType),
    [recs, recType],
  );

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return pool;
    return pool.filter((r) => {
      const hay = [r.name, r.city, r.address, r.notes]
        .filter(Boolean).map((x) => String(x).toLowerCase()).join(" ");
      return hay.includes(s);
    });
  }, [pool, q]);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  async function addSelected() {
    if (progress || selected.size === 0) return;
    const byId = new Map(pool.map((r) => [String(r.id), r]));
    const ids = Array.from(selected);
    setProgress({ done: 0, total: ids.length });
    const failedIds: string[] = [];
    let successCount = 0;
    for (let i = 0; i < ids.length; i++) {
      const r = byId.get(ids[i]);
      if (!r) { failedIds.push(ids[i]); continue; }
      try {
        await addRecommendationToDay({
          id: String(r.id),
          type: String(r.type),
          name: String(r.name),
          city: (r.city as string | null) ?? null,
          google_maps_url: (r.google_maps_url as string | null) ?? null,
          latitude: (r.latitude as number | null) ?? null,
          longitude: (r.longitude as number | null) ?? null,
          photo_url: (r.photo_url as string | null) ?? null,
        }, dayId);
        successCount++;
      } catch (e) {
        failedIds.push(ids[i]);
        toast.error(`${String(r.name)}: ${(e as Error).message}`);
      } finally {
        setProgress({ done: i + 1, total: ids.length });
      }
    }
    qc.invalidateQueries({ queryKey: ["day-entries", dayId] });
    qc.invalidateQueries({ queryKey: ["day-entries-summary", tripId] });
    if (successCount > 0) toast.success(`✅ נוספו ${successCount} פעילויות למסלול`);
    setSelected(new Set(failedIds));
    setProgress(null);
    if (failedIds.length === 0) onAdded();
  }

  return (
    <div className="rounded-lg border border-border bg-muted/30 p-2 space-y-2">
      <div className="text-[11px] font-medium text-muted-foreground px-1">
        הוסף פעילויות מההמלצות השמורות
      </div>
      {pool.length === 0 ? (
        <div className="text-[11px] text-muted-foreground px-1 py-1">
          אין המלצות שמורות ב{recType === "food" ? "אוכל" : "אטרקציות"}
        </div>
      ) : (
        <>
          <input
            type="text"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={recType === "food" ? "חפש בהמלצות: סושי, ראמן..." : "חפש בהמלצות: מוזיאון, פארק..."}
            dir="rtl"
            className="w-full rounded-md bg-background border border-input px-2 h-9 text-sm outline-none focus:border-[color:var(--accent)]"
          />
          <div className="max-h-[220px] overflow-y-auto space-y-1">
            {filtered.length === 0 && (
              <div className="text-[11px] text-muted-foreground px-1 py-1">לא נמצאו התאמות</div>
            )}
            {filtered.map((r) => {
              const id = String(r.id);
              const photo = (r.photo_url as string | null) ?? null;
              const rating = typeof r.google_rating === "number" ? (r.google_rating as number) : null;
              const notes = (r.notes as string | null) ?? null;
              const isSelected = selected.has(id);
              return (
                <button
                  key={id}
                  type="button"
                  disabled={!!progress}
                  onClick={() => toggle(id)}
                  className={`w-full text-right flex items-center gap-2 p-1.5 rounded-md border min-h-0 disabled:opacity-60 ${
                    isSelected
                      ? "bg-[color:var(--accent)]/10 border-[color:var(--accent)]"
                      : "bg-background hover:bg-muted border-transparent hover:border-border"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={isSelected}
                    readOnly
                    tabIndex={-1}
                    className="w-4 h-4 accent-[color:var(--accent)] shrink-0 pointer-events-none"
                  />
                  {photo ? (
                    <img src={photo} alt="" loading="lazy" className="w-9 h-9 rounded-md object-cover shrink-0" />
                  ) : (
                    <div className="w-9 h-9 rounded-md bg-muted shrink-0 flex items-center justify-center text-sm">
                      {recType === "food" ? "🍜" : "⛩"}
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="text-sm font-medium truncate flex items-center gap-1">
                      <span className="text-[10px] px-1 py-px rounded bg-[color:var(--accent-3)]/20 text-[color:var(--accent-3)] shrink-0">⭐ שמור</span>
                      <span className="truncate">{String(r.name)}</span>
                    </div>
                    <div className="text-[11px] text-muted-foreground truncate flex items-center gap-1">
                      {r.city ? <span>{String(r.city)}</span> : null}
                      {rating != null && <span>· ★ {rating.toFixed(1)}</span>}
                    </div>
                    {notes && (
                      <div className="text-[11px] text-muted-foreground/80 line-clamp-2 leading-tight mt-0.5">
                        {notes}
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
          <div className="sticky bottom-0 -mx-2 -mb-2 px-2 py-2 bg-muted/80 backdrop-blur border-t border-border flex items-center gap-2">
            <div className="text-[12px] text-muted-foreground flex-1">
              {progress
                ? `מוסיף ${progress.done} מתוך ${progress.total}...`
                : `נבחרו ${selected.size}`}
            </div>
            {selected.size > 0 && !progress && (
              <button
                type="button"
                onClick={() => setSelected(new Set())}
                className="text-[12px] text-muted-foreground px-2 h-8 rounded-md hover:bg-background min-h-0"
              >
                נקה
              </button>
            )}
            <button
              type="button"
              disabled={selected.size === 0 || !!progress}
              onClick={() => void addSelected()}
              className="text-[13px] font-medium px-3 h-8 rounded-md bg-[color:var(--accent)] text-white disabled:opacity-50 min-h-0"
            >
              ➕ הוסף את כל הנבחרים
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function PlaceForm({ dayId, defaultOrder, existing, searchArea, onDone, recType }: BaseFormProps & { recType: "attraction" | "food" }) {

  const [name, setName] = useState(existing?.title ?? "");
  const [time, setTime] = useState(existing?.time_of_day ?? "");
  const [area, setArea] = useState(existing?.location_name ?? "");
  const [mapsUrl, setMapsUrl] = useState(existing?.google_maps_url ?? "");
  // Food descriptions are "סוג: …\nהערות: …"; every other line (and every notes line) is kept.
  const [initialFood] = useState(() => {
    if (recType !== "food") return { foodType: "", notes: existing?.description ?? "" };
    const p = parseDescFields(existing?.description, ["סוג", "הערות"]);
    return { foodType: p.fields["סוג"], notes: notesWithExtra(p) };
  });
  const [foodType, setFoodType] = useState(initialFood.foodType);
  const [notes, setNotes] = useState(initialFood.notes);
  const [saveToRecs, setSaveToRecs] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(existing?.photo_url ?? null);
  const mut = useUpsert(dayId, existing);
  const qc = useQueryClient();
  const initialCoords = existing ? resolveDayLocation(existing) : null;
  const [resolvedCoords, setResolvedCoords] = useState<{ lat: number; lng: number } | null>(initialCoords);
  const [placeCoords, setPlaceCoords] = useState<{ lat: number; lng: number } | null>(initialCoords);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [placeSelected, setPlaceSelected] = useState<{ name: string; address: string } | null>(
    existing ? { name: existing.title, address: existing.location_name ?? "" } : null,
  );
  const [manualMode, setManualMode] = useState(!!existing);
  const resolver = useResolveMapsUrl(initialCoords);
  useEffect(() => { setResolvedCoords(resolver.resolved); }, [resolver.resolved]);
  // The stop's recommendation link. Choosing another place ("שנה" / a search result) drops it;
  // a manual rename that no longer names the linked recommendation asks before saving.
  const [linkedId, setLinkedId] = useState<string | null>(existing?.linked_recommendation_id ?? null);
  const { data: tripRecs = [] } = useRecs();
  const linkedRec = linkedId ? tripRecs.find((r) => r.id === linkedId) : undefined;
  const [unlinkAsk, setUnlinkAsk] = useState(false);
  // A place without a location can't be navigated to: adding one (or an edit that removes the
  // location it had) offers to save it as a note instead. Old entries that never had one are not blocked.
  const [noLocationAsk, setNoLocationAsk] = useState(false);
  const existingLinkedRec = existing?.linked_recommendation_id
    ? tripRecs.find((r) => r.id === existing.linked_recommendation_id)
    : undefined;
  const hadLocation = !!existing && storedHadLocation(existing, existingLinkedRec);

  // Suggestions near the user only make sense while adding to today.
  const { data: formDays = [] } = useDays();
  const todayKey = useTodayKey();
  const nearby = formDays.some((d) => d.id === dayId && d.date === todayKey)
    ? { recs: tripRecs.filter((r) => r.type === recType) }
    : undefined;

  function handlePlace(p: SelectedPlace) {
    setLinkedId(p.recId ?? null);
    setName(p.name);
    setArea(p.address);
    setMapsUrl(p.google_maps_url);
    setPlaceCoords(resolveDayLocation(p));
    setSelectedPlaceId(p.placeId ?? null);
    setPhotoUrl(p.photo_url);
    setPlaceSelected({ name: p.name, address: p.address });
  }

  function clearPlace() {
    setLinkedId(null);
    setPlaceSelected(null);
    setName("");
    setArea("");
    setMapsUrl("");
    setPlaceCoords(null);
    setSelectedPlaceId(null);
    setPhotoUrl(null);
  }

  /** "שמור כהערה": same text and time, no location, no recommendation link. */
  async function saveAsNote() {
    if (!assertOnline()) return;
    const body = recType === "food"
      ? [foodType && `סוג: ${foodType}`, notes].filter(Boolean).join("\n")
      : notes;
    await mut.submit({
      entry_type: "note", title: name.trim(),
      description: body.trim() || name.trim(), time_of_day: time || null,
      icon_emoji: "📝",
      location_name: area || null,
      ...(existing ? { google_maps_url: null, linked_recommendation_id: null, latitude: null, longitude: null } : {}),
      display_order: existing?.display_order ?? defaultOrder,
    }, onDone);
  }

  async function save(keepLink: string | null) {
    if (!assertOnline()) return;
    const selectedLocation = placeCoords ?? resolveDayLocation({ google_maps_url: mapsUrl });
    let link: string | null = keepLink;
    if (!existing && saveToRecs && !keepLink) {
      try {
        link = await saveRecommendation({
          type: recType, name: name.trim(), city: area || null,
          google_maps_url: mapsUrl || null, notes: notes || null,
          address: area || null,
          latitude: selectedLocation?.lat ?? null, longitude: selectedLocation?.lng ?? null,
          provider: selectedPlaceId ? "google" : null, provider_place_id: selectedPlaceId,
        });
        // the recommendation now exists even if the day entry below fails
        qc.invalidateQueries({ queryKey: ["recs"] });
      } catch (err) {
        if (isRecPlaceDuplicateError(err)) {
          const saved = await findRecByPlaceId(getActiveTripId(), selectedPlaceId);
          toast.error(recDuplicateMessage(saved));
        } else toast.error((err as Error).message);
      }
    }
    const foodDescription = (t: string, n: string) => [t && `סוג: ${t}`, n && `הערות: ${n}`].filter(Boolean).join("\n");
    const description = recType === "food"
      ? keepUnlessChanged(
          foodDescription(initialFood.foodType, initialFood.notes),
          foodDescription(foodType, notes),
          existing?.description ?? "",
        )
      : notes;
    let c: { lat: number; lng: number } | null = placeCoords;
    if (!c) {
      const local = resolveDayLocation({ google_maps_url: mapsUrl });
      const awaited = mapsUrl && !local && !resolvedCoords
        ? await resolver.tryResolve(mapsUrl)
        : null;
      c = local ?? resolvedCoords ?? awaited;
    }
    await mut.submit({
      entry_type: recType, title: name.trim(),
      description: description || null, time_of_day: time || null,
      icon_emoji: recType === "food" ? "🍜" : "⛩",
      location_name: area || null, google_maps_url: mapsUrl || null,
      linked_recommendation_id: link,
      latitude: c?.lat ?? null, longitude: c?.lng ?? null,
      photo_url: photoUrl,
      display_order: existing?.display_order ?? defaultOrder,
    }, onDone);
  }

  useFormDirty({ name, time, area, mapsUrl, foodType, notes, photoUrl, linkedId, saveToRecs });

  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      if (!assertOnline()) return;
      if (!name.trim()) { toast.error(recType === "food" ? "שם המסעדה חסר" : "שם האטרקציה חסר"); return; }
      const rule = locationSaveRule({
        entryType: recType,
        hasLocation: formHasLocation({
          point: placeCoords ?? resolvedCoords,
          mapsUrl,
          linked: linkedRec ?? null,
        }),
        existing: existing ? { hadLocation } : null,
      });
      if (rule === "ask-note") {
        setNoLocationAsk(true);
        return;
      }
      // A manual rename whose name no longer shares a word with the linked recommendation asks.
      const renamed = !!existing && name.trim() !== existing.title.trim();
      if (renamed && linkedRec && linkedRecNameConflict({ title: name }, linkedRec)) {
        setUnlinkAsk(true);
        return;
      }
      void save(linkedId);
    }} className="space-y-3">
      <ChoiceDialog
        open={unlinkAsk}
        title={`התחנה מקושרת ל-${linkedRec?.name ?? ""}. לנתק?`}
        description="השם החדש לא תואם להמלצה המקושרת."
        onCancel={() => setUnlinkAsk(false)}
        choices={[
          { label: "נתק", primary: true, testId: "edit-unlink", onSelect: () => { setUnlinkAsk(false); setLinkedId(null); void save(null); } },
          { label: "השאר", testId: "edit-keep", onSelect: () => { setUnlinkAsk(false); void save(linkedId); } },
        ]}
      />
      <ChoiceDialog
        open={noLocationAsk}
        title="לא נבחר מיקום. לשמור כהערה?"
        description={recType === "food" ? "מסעדה בלי מיקום לא תופיע כתחנה לניווט." : "אטרקציה בלי מיקום לא תופיע כתחנה לניווט."}
        onCancel={() => setNoLocationAsk(false)}
        choices={[
          { label: "שמור כהערה", primary: true, testId: "no-location-note", onSelect: () => { setNoLocationAsk(false); void saveAsNote(); } },
          { label: "חזור לעריכה", testId: "no-location-back", onSelect: () => setNoLocationAsk(false) },
        ]}
      />
      {mut.dialog}
      {!manualMode && !placeSelected && !existing && (
        <SavedRecsPicker
          recType={recType}
          dayId={dayId}
          onAdded={onDone}
        />
      )}
      {!manualMode && !placeSelected && (
        <>
          <div className="text-[11px] text-muted-foreground px-1">או חפש מקום חדש בגוגל</div>
          <PlacesSearch onSelect={handlePlace} placeholder={recType === "food" ? "חפש מסעדה..." : "חפש אטרקציה..."} nearby={nearby} area={searchArea} />
          <button type="button" onClick={() => setManualMode(true)}
            className="text-xs text-muted-foreground underline min-h-0 h-auto p-0">
            הוסף ידנית
          </button>
        </>
      )}

      {placeSelected && (
        <div className="rounded-lg border border-[color:var(--accent-3)]/40 bg-[color:var(--accent-3)]/10 p-2 text-xs flex items-start gap-2">
          {photoUrl && (
            <img src={photoUrl} alt="" className="w-10 h-10 rounded-md object-cover shrink-0" />
          )}
          <div className="flex-1 min-w-0">
            <div className="text-[color:var(--accent-3)]">✅ {placeSelected.name}</div>
            {placeSelected.address && (
              <div className="text-muted-foreground truncate"><bdi>{placeSelected.address}</bdi></div>
            )}
            {placeCoords && <div className="text-[10px] text-muted-foreground mt-0.5">✅ מיקום זוהה</div>}
          </div>
          <button type="button" onClick={clearPlace}
            className="text-[color:var(--accent)] underline min-h-0 h-auto p-0 shrink-0">שנה</button>
        </div>
      )}

      {(manualMode || placeSelected) && (
        <>
          <div><L>{recType === "food" ? "שם המסעדה" : "שם האטרקציה"}</L><input value={name} onChange={(e) => setName(e.target.value)} required className={inputCls} /></div>
          {existing && !hadLocation && !formHasLocation({ point: placeCoords ?? resolvedCoords, mapsUrl, linked: linkedRec ?? null }) && (
            <div className="text-[12px] text-muted-foreground">אין מיקום שמור לתחנה הזו. אפשר להוסיף לינק גוגל מפות כדי שתופיע בניווט.</div>
          )}
          <div><L>שעה מתוכננת</L><input type="time" value={time} onChange={(e) => setTime(e.target.value)} dir="ltr" className={inputCls} /></div>
          <div><L>אזור / שכונה</L><input value={area} onChange={(e) => setArea(e.target.value)} dir="ltr" className={inputCls} /></div>
          {recType === "food" && (
            <div><L>סוג אוכל</L><input value={foodType} onChange={(e) => setFoodType(e.target.value)} placeholder="ראמן, סושי..." className={inputCls} /></div>
          )}
          {manualMode && !placeSelected && (
            <div>
              <L>לינק גוגל מפות</L>
              <input
                type="url" value={mapsUrl}
                onChange={(e) => { setMapsUrl(e.target.value); resolver.scheduleDebounced(e.target.value); }}
                onBlur={(e) => { void resolver.tryResolve(e.target.value); }}
                dir="ltr" placeholder="https://maps.app.goo.gl/..." className={inputCls}
              />
              <CoordStatus status={resolver.status} />
            </div>
          )}
          <div><L>הערות</L><textarea value={notes} onChange={(e) => setNotes(e.target.value)} className={textareaCls} /></div>
          {!existing && (
            <label className="flex items-center gap-2 py-2 text-sm">
              <input type="checkbox" checked={saveToRecs} onChange={(e) => setSaveToRecs(e.target.checked)} className="w-4 h-4 accent-[color:var(--accent)]" />
              <span>שמור גם בהמלצות</span>
            </label>
          )}
          <button type="submit" disabled={mut.isPending} className={btnCls}>{mut.isPending ? "שומר..." : "שמור"}</button>
        </>
      )}
    </form>
  );
}


const TRANSPORT_KEYS = ["סוג", "מוצא", "יעד", "משך", "הערות"];
function transportDescription(kind: string, from: string, to: string, duration: string, notes: string): string {
  return [
    `סוג: ${kind}`,
    from && `מוצא: ${from}`,
    to && `יעד: ${to}`,
    duration && `משך: ${duration}`,
    notes && `הערות: ${notes}`,
  ].filter(Boolean).join("\n");
}
const transportTitle = (kind: string, from: string, to: string) => `${kind}${from && to ? ` · ${from} → ${to}` : ""}`;

function TransportForm({ dayId, defaultOrder, existing, onDone }: BaseFormProps) {
  // Text outside the "key: value" lines goes to the notes box instead of being dropped; title and
  // description are rebuilt only when a field that goes into them changed.
  const [initial] = useState(() => {
    const p = parseDescFields(existing?.description, TRANSPORT_KEYS);
    return {
      kind: p.fields["סוג"] || "רכבת",
      from: p.fields["מוצא"], to: p.fields["יעד"], duration: p.fields["משך"],
      notes: notesWithExtra(p),
    };
  });
  const [kind, setKind] = useState(initial.kind);
  const [from, setFrom] = useState(initial.from);
  const [to, setTo] = useState(initial.to);
  const [time, setTime] = useState(existing?.time_of_day ?? "");
  const [duration, setDuration] = useState(initial.duration);
  const [notes, setNotes] = useState(initial.notes);
  const mut = useUpsert(dayId, existing);
  useFormDirty({ kind, from, to, time, duration, notes });
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      if (!assertOnline()) return;
      const description = existing
        ? keepUnlessChanged(
            transportDescription(initial.kind, initial.from, initial.to, initial.duration, initial.notes),
            transportDescription(kind, from, to, duration, notes),
            existing.description ?? "",
          )
        : transportDescription(kind, from, to, duration, notes);
      const title = existing
        ? keepUnlessChanged(transportTitle(initial.kind, initial.from, initial.to), transportTitle(kind, from, to), existing.title)
        : transportTitle(kind, from, to);
      void mut.submit({
        entry_type: "transport", title,
        description: description || null, time_of_day: time || null, icon_emoji: "🚆",
        display_order: existing?.display_order ?? defaultOrder,
      }, onDone);
    }} className="space-y-3">
      {mut.dialog}
      <div><L>סוג</L>
        <select value={kind} onChange={(e) => setKind(e.target.value)} className={inputCls}>
          {!isTransportType(kind) && <option>{kind}</option>}
          {transportOptionsFor(kind).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div><L>מוצא</L><input value={from} onChange={(e) => setFrom(e.target.value)} className={inputCls} /></div>
        <div><L>יעד</L><input value={to} onChange={(e) => setTo(e.target.value)} className={inputCls} /></div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div><L>שעת יציאה</L><input type="time" value={time} onChange={(e) => setTime(e.target.value)} dir="ltr" className={inputCls} /></div>
        <div><L>משך</L><input value={duration} onChange={(e) => setDuration(e.target.value)} placeholder="2.5 שעות" className={inputCls} /></div>
      </div>
      <div><L>הערות</L><textarea value={notes} onChange={(e) => setNotes(e.target.value)} className={textareaCls} /></div>
      <button type="submit" disabled={mut.isPending} className={btnCls}>{mut.isPending ? "שומר..." : "שמור"}</button>
    </form>
  );
}

function NoteForm({ dayId, defaultOrder, existing, onDone }: BaseFormProps) {
  const [title, setTitle] = useState(existing?.title === "הערה" ? "" : (existing?.title ?? ""));
  const [content, setContent] = useState(existing?.description ?? "");
  const mut = useUpsert(dayId, existing);
  useFormDirty({ title, content });
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      if (!assertOnline()) return;
      if (!content.trim()) { toast.error("תוכן חסר"); return; }
      void mut.submit({
        entry_type: "note", title: title.trim() || "הערה",
        description: content, icon_emoji: "📝",
        display_order: existing?.display_order ?? defaultOrder,
      }, onDone);
    }} className="space-y-3">
      {mut.dialog}
      <div><L>כותרת (לא חובה)</L><input value={title} onChange={(e) => setTitle(e.target.value)} className={inputCls} /></div>
      <div><L>תוכן</L><textarea value={content} onChange={(e) => setContent(e.target.value)} required rows={5} className={textareaCls} /></div>
      <button type="submit" disabled={mut.isPending} className={btnCls}>{mut.isPending ? "שומר..." : "שמור"}</button>
    </form>
  );
}
