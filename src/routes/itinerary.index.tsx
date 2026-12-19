import { createFileRoute, useElementScrollRestoration, useNavigate, useRouter } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pencil, Trash2, Check, X, MoreHorizontal, Sparkles, Download, Search } from "lucide-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDays, useTrip, useTripIsActive } from "@/hooks/use-trip";
import { isReloadedEntry } from "@/lib/document-entry";
import { hebDate, hebWeekday } from "@/lib/format";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTripId } from "@/hooks/use-active-trip";
import { useActiveVersion } from "@/hooks/use-versions";
import { VersionSelector } from "@/components/VersionSelector";
import { EmptyState } from "@/components/EmptyState";
import { toast } from "sonner";
import { useDayWeather } from "@/hooks/use-weather";
import { WeatherIcon } from "@/components/WeatherIcon";
import { BottomSheet } from "@/components/BottomSheet";
import { DISCARD_CONFIRM, showUndoToast, useConfirm, useEmptiedGuard } from "@/components/DataGuard";
import { emptiedFields } from "@/lib/edit-guard";
import { updateWithUndo } from "@/lib/undo-write";
import { generateAIPrompt, generatePlanningPrompt } from "@/lib/export-to-ai";
import { isMostlyEmpty } from "@/lib/planning-brief";
import { InitialPlanCard } from "@/components/InitialPlanCard";
import { useBaseCurrency } from "@/lib/currency";
import { ExportAISheet } from "@/components/ExportAISheet";
import { ImportAISheet } from "@/components/ImportAISheet";


function DayWeatherBadge({ city, date }: { city: string | null; date: string }) {
  const w = useDayWeather(city, date);
  if (!w) return null;
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums shrink-0" dir="ltr">
      <WeatherIcon condition={w.condition} size="sm" />
      {w.tempMax}°/{w.tempMin}°
      {w.precipitation > 5 && <span>💧</span>}
    </span>
  );
}

export const Route = createFileRoute("/itinerary/")({
  head: () => ({
    meta: [
      { title: "מסלול הטיול | Travel Way" },
      { name: "description", content: "סקירת ימי הטיול, הערים והתחנות המתוכננות ב־Travel Way." },
      { property: "og:title", content: "מסלול הטיול | Travel Way" },
      { property: "og:description", content: "כל ימי הטיול והתחנות המתוכננות במבט אחד." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Itinerary,
});

type EntryRow = {
  id: string;
  day_id: string;
  entry_type: string;
  icon_emoji: string | null;
  title: string;
  location_name: string | null;
  time_of_day: string | null;
  display_order: number;
  photo_url: string | null;
  latitude: number | string | null;
  longitude: number | string | null;
  recommendations?: { name: string | null; address: string | null } | null;
};


function iconFor(t: string) {
  const m: Record<string, string> = {
    flight: "✈️",
    hotel_checkin: "🏨",
    attraction: "⛩",
    food: "🍜",
    transport: "🚆",
    shopping: "🛍",
    note: "📝",
  };
  return m[t] ?? "•";
}

function buildSummary(entries: EntryRow[], fullTitles = false): string {
  // Light overview isolates complete titles; dark keeps its existing presentation.
  const title = (value: string, legacyLimit: number) => fullTitles
    ? `\u2068${value}\u2069`
    : value.slice(0, legacyLimit);
  const byType = {
    attraction: entries.filter((e) => e.entry_type === "attraction"),
    food: entries.filter((e) => e.entry_type === "food"),
    hotel: entries.filter((e) => e.entry_type === "hotel_checkin"),
    transport: entries.filter((e) => e.entry_type === "transport"),
    flight: entries.filter((e) => e.entry_type === "flight"),
  };

  const parts: string[] = [];

  // Flight first
  if (byType.flight.length) {
    parts.push(`✈️ ${title(byType.flight[0].title, 20)}`);
  }

  // Hotel
  if (byType.hotel.length) {
    parts.push(`🏨 ${title(byType.hotel[0].title, 18)}`);
  }

  // Attractions: show first 2 by name
  if (byType.attraction.length === 1) {
    parts.push(`⛩ ${title(byType.attraction[0].title, 20)}`);
  } else if (byType.attraction.length === 2) {
    parts.push(`⛩ ${title(byType.attraction[0].title, 15)} · ${title(byType.attraction[1].title, 15)}`);
  } else if (byType.attraction.length > 2) {
    parts.push(`⛩ ${title(byType.attraction[0].title, 15)} · ${title(byType.attraction[1].title, 12)} +${byType.attraction.length - 2}`);
  }

  // Food: show first by name + count
  if (byType.food.length === 1) {
    parts.push(`🍜 ${title(byType.food[0].title, 20)}`);
  } else if (byType.food.length > 1) {
    parts.push(`🍜 ${title(byType.food[0].title, 15)} +${byType.food.length - 1}`);
  }

  // Transport
  if (byType.transport.length) {
    parts.push("🚆 תחבורה");
  }

  // Max 3 parts total
  return parts.slice(0, 3).join("  ");
}

function localDateKey() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
}

function Itinerary() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const tripId = useActiveTripId();
  const baseCurrency = useBaseCurrency();
  const { version: activeVersion } = useActiveVersion(tripId);
  const { data: trip } = useTrip();
  const { data: days = [], isLoading } = useDays();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [dayMenuId, setDayMenuId] = useState<string | null>(null);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const suppressDayClick = useRef(false);

  const refreshDays = () => {
    qc.invalidateQueries({ queryKey: ["days"] });
    qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
  };
  const saveCity = useMutation({
    mutationFn: async ({ id, city, before }: { id: string; city: string; before: string | null }) =>
      updateWithUndo("itinerary_days", id, { city_label: before }, { city_label: city }),
    onSuccess: (res) => {
      refreshDays();
      setEditingId(null);
      if (res.changed) showUndoToast("העיר נשמרה", res.undo, { onUndone: refreshDays });
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const cityGuard = useEmptiedGuard();
  const { confirm: askConfirm, dialog: confirmDialog } = useConfirm();
  /** Save a day's city; clearing a non-empty one asks first. */
  const submitCity = async (d: { id: string; city_label: string | null }) => {
    if (saveCity.isPending) return;
    if (!(await cityGuard.check(emptiedFields({ city_label: d.city_label }, { city_label: editValue })))) return;
    saveCity.mutate({ id: d.id, city: editValue, before: d.city_label ?? null });
  };
  /** Leave the city editor; with an unsaved change, ask first. */
  const cancelCityEdit = async (d: { city_label: string | null }) => {
    if (editValue.trim() !== (d.city_label ?? "").trim() && !(await askConfirm(DISCARD_CONFIRM))) return;
    setEditingId(null);
  };

  const delDay = useMutation({
    mutationFn: async (id: string) => {
      const { count } = await supabase
        .from("day_entries")
        .select("id", { count: "exact", head: true })
        .eq("day_id", id);
      if ((count ?? 0) > 0) throw new Error("יש פריטים ביום זה — מחקו אותם קודם");
      const { error } = await supabase.from("itinerary_days").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["days"] });
      toast.success("היום נמחק");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const { data: entriesByDay = {} } = useQuery<Record<string, EntryRow[]>>({
    queryKey: ["day-entries-summary", tripId, activeVersion?.id ?? null, "itinerary"],
    enabled: !!tripId && !!activeVersion?.id,
    queryFn: async () => {
      // Load in pages so trips with >1000 entries aren't truncated by the API row limit.
      const PAGE = 1000;
      const all: EntryRow[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase
          .from("day_entries")
          .select(
            "id, day_id, entry_type, icon_emoji, title, location_name, time_of_day, display_order, photo_url, latitude, longitude, google_maps_url, linked_recommendation_id, recommendations!day_entries_linked_recommendation_id_fkey(name, address), itinerary_days!inner(trip_id, version_id)"
          )
          .eq("itinerary_days.trip_id", tripId)
          .eq("itinerary_days.version_id", activeVersion!.id)
          .order("display_order")
          .order("created_at")
          .order("id")
          .range(from, from + PAGE - 1);
        if (error) throw error;
        const rows = (data ?? []) as unknown as EntryRow[];
        all.push(...rows);
        if (rows.length < PAGE) break;
      }
      const map: Record<string, EntryRow[]> = {};
      for (const e of all) {
        (map[e.day_id] ||= []).push(e);
      }
      return map;
    },
  });

  const [query, setQuery] = useState("");
  useEffect(() => {
    setQuery("");
  }, [tripId, activeVersion?.id]);
  const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
  const term = norm(query);
  const searchResults = useMemo(() => {
    if (!term) return [];
    const dayById = new Map(days.map((d) => [d.id, d]));
    const out: { entry: EntryRow; day: (typeof days)[number] }[] = [];
    for (const d of days) {
      for (const e of entriesByDay[d.id] ?? []) {
        const r = e.recommendations;
        if ([e.title, e.location_name, r?.name, r?.address].some((v) => norm(v).includes(term))) {
          const day = dayById.get(e.day_id);
          if (day) out.push({ entry: e, day });
        }
      }
    }
    return out;
  }, [term, days, entriesByDay]);


  const grouped = useMemo(() => {
    const groups: { city: string; days: typeof days }[] = [];
    for (const d of days) {
      const label = d.city_label ?? "";
      const last = groups[groups.length - 1];
      if (last && last.city === label) last.days.push(d);
      else groups.push({ city: label, days: [d] });
    }
    return groups;
  }, [days]);

  // City strip active tracking via IntersectionObserver
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
  const [activeCity, setActiveCity] = useState<string>("");

  useEffect(() => {
    if (grouped.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
        if (visible[0]) {
          const key = (visible[0].target as HTMLElement).dataset.cityKey;
          if (key) setActiveCity(key);
        }
      },
      { rootMargin: "-20% 0px -60% 0px", threshold: [0, 0.25, 0.5] }
    );
    for (const key in sectionRefs.current) {
      const el = sectionRefs.current[key];
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, [grouped]);

  // During the trip, a fresh visit opens on today's card. When scrollRestoration has a saved
  // position for this history entry (back from a day, forward, reload) it wins: the entry is
  // read on the first render only, before this visit records anything of its own.
  const tripActive = useTripIsActive();
  const restoreEntry = useElementScrollRestoration({
    getElement: () => (typeof window === "undefined" ? undefined : window),
  });
  const router = useRouter();
  const restoringRef = useRef(
    restoreEntry != null &&
      !isReloadedEntry(router.latestLocation.state.__TSR_key),
  );
  const autoScrolledRef = useRef(false);
  const daysReady = !isLoading && !!activeVersion && days.length > 0;
  useEffect(() => {
    if (autoScrolledRef.current || restoringRef.current || !tripActive || !daysReady) return;
    let raf2 = 0;
    // Two frames: after the router's own scroll-to-top for this navigation.
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        autoScrolledRef.current = true;
        const el = document.querySelector<HTMLElement>('.itinerary-overview .overview-day[data-today="true"]');
        el?.scrollIntoView({ behavior: "auto", block: "center" });
      });
    });
    return () => { cancelAnimationFrame(raf1); cancelAnimationFrame(raf2); };
  }, [tripActive, daysReady]);

  function scrollToCity(key: string) {
    const el = sectionRefs.current[key];
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function clearLongPress() {
    if (longPressTimer.current) clearTimeout(longPressTimer.current);
    longPressTimer.current = null;
    pressStart.current = null;
  }

  function startLongPress(dayId: string, x: number, y: number) {
    clearLongPress();
    pressStart.current = { x, y };
    longPressTimer.current = setTimeout(() => {
      suppressDayClick.current = true;
      setDayMenuId(dayId);
      longPressTimer.current = null;
    }, 500);
  }

  if (isLoading || !activeVersion) return <ListSkeleton />;

  if (days.length === 0) {
    return (
      <div className="pt-6">
        <EmptyState variant="trip" title="עדיין אין ימים" hint="הימים ייווצרו אוטומטית לפי תאריכי הטיול" />
      </div>
    );
  }

  return (
    <div className="itinerary-overview space-y-3 overflow-x-hidden pt-2 pb-24">
      <style>{`
        html:not(.dark) .itinerary-overview { background: var(--background); }
        html:not(.dark) .itinerary-overview > :not(style) { margin-block-end: 6px; }
        html:not(.dark) .itinerary-overview .overview-search { margin-block-end: 4px; }
        html:not(.dark) .itinerary-overview .overview-header { align-items: center; gap: 8px; }
        html:not(.dark) .itinerary-overview .overview-header h1 { font-size: 22px; font-weight: 700; line-height: 1.25; letter-spacing: 0; }
        html:not(.dark) .itinerary-overview .overview-header p { margin-top: 2px; font-size: 13px; }
        html:not(.dark) .itinerary-overview .overview-city-strip { background: var(--background); }
        html:not(.dark) .itinerary-overview .overview-city-strip button { font-size: 12px; height: auto; min-height: 44px; max-width: calc(100vw - 48px); }
        html:not(.dark) .itinerary-overview .overview-city-strip button > span { height: auto; min-height: 32px; padding-block: 5px; min-width: 0; }
        html:not(.dark) .itinerary-overview .overview-city-strip button > span > span:first-child { min-width: 0; white-space: normal; overflow-wrap: anywhere; line-height: 1.4; }
        html:not(.dark) .itinerary-overview .overview-city-strip button > span > span:last-child { flex-shrink: 0; }
        html:not(.dark) .itinerary-overview .overview-city-strip .bg-accent { background: var(--accent-soft); color: var(--accent-text); }
        html:not(.dark) .itinerary-overview .overview-group-heading { margin-top: 8px; margin-bottom: 6px; }
        html:not(.dark) .itinerary-overview .overview-city-label { min-width: 0; max-width: 80%; font-size: 15px; font-weight: 650; color: var(--foreground); text-align: right; overflow-wrap: anywhere; letter-spacing: 0; text-transform: none; }
        html:not(.dark) .itinerary-overview .overview-day { border-radius: var(--radius-card); background: var(--surface); }
        html:not(.dark) .itinerary-overview .overview-day[data-empty="true"] { background: var(--background); opacity: 1; }
        html:not(.dark) .itinerary-overview .overview-day[data-today="true"] { background: var(--accent-soft); border-color: var(--accent); }
        html:not(.dark) .itinerary-overview .overview-day-content { padding: 11px 14px; min-height: 66px; }
        html:not(.dark) .itinerary-overview .overview-day-heading { grid-template-columns: auto auto minmax(0,1fr); gap: 8px; align-items: baseline; }
        html:not(.dark) .itinerary-overview .overview-day-heading > span:last-child { justify-self: start; padding-inline-start: 8px; border-inline-start: 1px solid var(--border-strong); }
        html:not(.dark) .itinerary-overview .overview-day[data-today="true"] .overview-day-heading { padding-inline-end: 36px; }
        html:not(.dark) .itinerary-overview .overview-day-number { font-size: 16px; font-weight: 700; color: var(--accent-text); }
        html:not(.dark) .itinerary-overview .overview-day-heading > span:not(.overview-day-number) { font-size: 12px; }
        .itinerary-overview .overview-summary-full { display: none; }
        html:not(.dark) .itinerary-overview .overview-summary-legacy { display: none; }
        html:not(.dark) .itinerary-overview .overview-summary-full { display: -webkit-box; }
        html:not(.dark) .itinerary-overview .overview-summary { margin-top: 6px; font-size: 13px; line-height: 1.65; overflow-wrap: break-word; text-align: right; }
        html:not(.dark) .itinerary-overview .overview-today { top: 12px; left: 10px; font-size: 11px; font-weight: 650; background: var(--surface); color: var(--accent-text); }
        html:not(.dark) .itinerary-overview .overview-search-result > span:nth-child(2) > span { white-space: normal; overflow-wrap: anywhere; }
      `}</style>
      {cityGuard.dialog}
      {confirmDialog}
      <header className="overview-header relative grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <h1 className="text-[20px] font-medium">מסלול</h1>
          <p className="mt-1 truncate text-[12px] text-muted-foreground">
            {trip?.destination_country} · {days.length} ימים
          </p>
        </div>
        <div className="relative shrink-0">
          <button
            type="button"
            aria-label="פעולות מסלול"
            aria-expanded={headerMenuOpen}
            onClick={() => setHeaderMenuOpen((open) => !open)}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-border bg-surface text-foreground"
          >
            <MoreHorizontal size={20} />
          </button>
          {headerMenuOpen && (
            <div className="absolute left-0 top-12 z-30 w-44 overflow-hidden rounded-xl border border-border bg-popover p-1 shadow-md">
              <button
                type="button"
                onClick={() => {
                  setHeaderMenuOpen(false);
                  setExportOpen(true);
                }}
                className="flex h-11 w-full items-center gap-2 rounded-lg px-3 text-right text-[13px] text-foreground"
              >
                <Sparkles size={16} />
                ייצא ל-AI
              </button>
              <button
                type="button"
                onClick={() => {
                  setHeaderMenuOpen(false);
                  setImportOpen(true);
                }}
                className="flex h-11 w-full items-center gap-2 rounded-lg px-3 text-right text-[13px] text-foreground"
              >
                <Download size={16} />
                ייבא
              </button>
            </div>
          )}
        </div>
      </header>

      <VersionSelector tripId={tripId} />

      {daysReady && isMostlyEmpty(days.map((d) => d.id), Object.fromEntries(Object.entries(entriesByDay).map(([k, v]) => [k, v.length]))) && (
        <InitialPlanCard onPaste={() => setPlanOpen(true)} />
      )}

      <div className="overview-search relative">
        <Search size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="חפש מקום במסלול"
          aria-label="חפש מקום במסלול"
          className="h-11 w-full rounded-xl border border-border bg-surface pr-9 pl-11 text-[14px] outline-none focus:border-accent [&::-webkit-search-cancel-button]:hidden"
        />
        {query && (
          <button
            type="button"
            aria-label="נקה חיפוש"
            onClick={() => setQuery("")}
            className="absolute left-0 top-0 flex h-11 w-11 items-center justify-center text-muted-foreground"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {term && (
        searchResults.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-muted-foreground">לא נמצא מקום במסלול</p>
        ) : (
          <div className="space-y-1.5">
            <p className="text-[11px] text-muted-foreground">{searchResults.length} תוצאות</p>
            {searchResults.map(({ entry, day }) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => navigate({ to: "/itinerary/$dayId", params: { dayId: day.id } })}
                className="overview-search-result flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-border bg-card px-3 py-2 text-right"
              >
                <span className="shrink-0 text-base">{entry.icon_emoji || iconFor(entry.entry_type)}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium text-foreground">{entry.title}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {[`יום ${day.day_number}`, hebDate(day.date), day.city_label].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )
      )}

      {/* City navigation strip */}
      {!term && grouped.length > 1 && (
        <div className="overview-city-strip sticky top-0 z-10 -mx-4 overflow-x-auto border-b border-border bg-surface px-4 no-scrollbar">
          <div className="flex w-max gap-1.5" dir="rtl">
            {grouped.map((g, i) => {
              const key = `${g.city || "—"}-${i}`;
              const active = activeCity === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => scrollToCity(key)}
                  className={`flex h-11 items-center justify-center rounded-full px-1 text-[11px] whitespace-nowrap transition-colors ${
                    active
                      ? "text-accent-foreground"
                      : "text-muted-foreground"
                  }`}
                >
                  <span className={`flex h-8 items-center rounded-full px-3 ${active ? "bg-accent" : "border border-border bg-surface"}`}>
                    <span dir="ltr" className="inline-block align-middle">
                      {g.city || "ללא עיר"}
                    </span>
                    <span className="ms-1 opacity-70">· {g.days.length} י'</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!term && grouped.map((g, gi) => {
        const key = `${g.city || "—"}-${gi}`;
        return (
          <section
            key={key}
            data-city-key={key}
            ref={(el) => { sectionRefs.current[key] = el; }}
            className="scroll-mt-14"
          >
            {/* Group divider header */}
            <div className="overview-group-heading mt-3 mb-1 flex items-center gap-2">
              <div className="h-px flex-1 bg-border opacity-60" />
              <div className="overview-city-label text-[11px] font-medium tracking-[0.05em] text-muted-foreground uppercase" dir="ltr">
                {g.city || "ללא עיר"}
              </div>
              <div className="h-px flex-1 bg-border opacity-60" />
            </div>

            <div className="space-y-2">
              {g.days.map((d) => {
                const entries = entriesByDay[d.id] ?? [];
                const isEditing = editingId === d.id;
                const isEmpty = entries.length === 0;
                const summary = buildSummary(entries);
                const isToday = d.date === localDateKey();
                const menuOpen = dayMenuId === d.id;

                return (
                  <div
                    key={d.id}
                    data-empty={isEmpty}
                    data-today={isToday}
                    className={`overview-day relative overflow-visible rounded-xl transition-colors ${
                      isEmpty
                        ? "border border-dashed border-border-strong bg-transparent opacity-65"
                        : "border border-border bg-card"
                    } ${isToday ? "border-s-[3px] border-s-accent" : ""}`}
                  >
                    {isToday && (
                      <span className="overview-today absolute top-2 left-2 z-10 rounded-full bg-accent px-1.5 py-0.5 text-[10px] text-accent-foreground">
                        היום
                      </span>
                    )}
                    <div className={`overview-day-content ${isEmpty ? "px-3.5 py-2.5" : `min-h-[72px] px-3.5 py-3 ${isToday ? "ps-5" : ""}`}`}>
                      <button
                        type="button"
                        aria-label={`פתח יום ${d.day_number}`}
                        onPointerDown={(event) => startLongPress(d.id, event.clientX, event.clientY)}
                        onPointerMove={(event) => {
                          const start = pressStart.current;
                          if (start && (Math.abs(event.clientX - start.x) > 8 || Math.abs(event.clientY - start.y) > 8)) {
                            clearLongPress();
                          }
                        }}
                        onPointerUp={clearLongPress}
                        onPointerCancel={clearLongPress}
                        onPointerLeave={clearLongPress}
                        onContextMenu={(event) => {
                          event.preventDefault();
                          setDayMenuId(d.id);
                        }}
                        onClick={() => {
                          if (isEditing) return;
                          if (suppressDayClick.current) {
                            suppressDayClick.current = false;
                            return;
                          }
                          navigate({ to: "/itinerary/$dayId", params: { dayId: d.id } });
                        }}
                        className="block min-h-11 w-full min-w-0 text-right"
                      >
                        <span className="overview-day-heading grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
                          <span className={`overview-day-number shrink-0 text-[13px] font-medium ${isEmpty ? "text-muted-foreground" : "text-accent"}`}>
                            יום {d.day_number}
                          </span>
                          <span className="truncate text-center text-[11px] text-muted-foreground">
                            {hebWeekday(d.date)}
                          </span>
                          <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">
                            {hebDate(d.date)}
                          </span>
                        </span>
                        {isEmpty ? (
                          <span className="mt-1 block truncate text-center text-[11px] text-muted-foreground">
                            לחץ לתכנון +
                          </span>
                        ) : (
                          <>
                            {summary && (
                              <span className="overview-summary overview-summary-legacy mt-1 block line-clamp-2 text-[11px] text-foreground">
                                {summary}
                              </span>
                            )}
                            {summary && (
                              <span className="overview-summary overview-summary-full mt-1 line-clamp-2 text-[11px] text-foreground" dir="rtl">
                                {buildSummary(entries, true)}
                              </span>
                            )}
                            <span className="mt-0.5 flex min-h-4 items-center">
                              <DayWeatherBadge city={d.city_label ?? null} date={d.date} />
                            </span>
                          </>
                        )}
                      </button>

                      {menuOpen && !isEditing && (
                        <div className="absolute left-2 top-11 z-20 w-48 overflow-hidden rounded-xl border border-border bg-popover p-1 shadow-md">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDayMenuId(null);
                              setEditValue(d.city_label ?? "");
                              setEditingId(d.id);
                            }}
                            className="flex h-11 w-full items-center gap-2 rounded-lg px-3 text-right text-[13px] text-foreground"
                          >
                            <Pencil size={16} />
                            ערוך עיר
                          </button>
                          <button
                            type="button"
                            disabled={!isEmpty}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (!isEmpty) return;
                              setDayMenuId(null);
                              if (confirm(`למחוק את יום ${d.day_number}?`)) delDay.mutate(d.id);
                            }}
                            className="flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-right text-[13px] text-destructive disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Trash2 size={16} />
                            <span className="min-w-0">
                              <span className="block">מחק</span>
                              {!isEmpty && <span className="block text-[10px] text-muted-foreground">הסר קודם את הפעילויות</span>}
                            </span>
                          </button>
                        </div>
                      )}

                    {isEditing && (
                      <div
                        className="mt-2 grid grid-cols-[minmax(0,1fr)_44px_44px] items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          autoFocus
                          value={editValue}
                          dir="ltr"
                          onChange={(e) => setEditValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") void submitCity(d);
                            if (e.key === "Escape") void cancelCityEdit(d);
                          }}
                          className="min-w-0 rounded-md border border-input bg-background px-2 text-xs outline-none focus:border-accent"
                          placeholder="עיר / איזור"
                        />
                        <button
                          type="button"
                          onClick={() => void submitCity(d)}
                          aria-label="שמור עיר"
                          className="flex h-11 w-11 items-center justify-center rounded-md text-success"
                        >
                          <Check size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void cancelCityEdit(d)}
                          aria-label="בטל עריכת עיר"
                          className="flex h-11 w-11 items-center justify-center rounded-md text-muted-foreground"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    )}

                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}

      <ExportAISheet
        open={exportOpen}
        onOpenChange={setExportOpen}
        queryKey={["ai-export", tripId, baseCurrency]}
        generate={() => generateAIPrompt(tripId, baseCurrency)}
      />

      <ImportAISheet
        open={planOpen}
        onOpenChange={setPlanOpen}
        tripId={tripId}
        getPrompt={() => generatePlanningPrompt(tripId).then((r) => r.prompt)}
        promptKey="planning-brief"
        days={days.map((d) => ({
          id: d.id,
          day_number: d.day_number,
          date: d.date,
          city_label: d.city_label,
        }))}
      />

      <ImportAISheet
        open={importOpen}
        onOpenChange={setImportOpen}
        tripId={tripId}
        getPrompt={() => generateAIPrompt(tripId, baseCurrency).then((r) => r.prompt)}
        days={days.map((d) => ({
          id: d.id,
          day_number: d.day_number,
          date: d.date,
          city_label: d.city_label,
        }))}
      />
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="pt-2 space-y-3 animate-pulse">
      {[0, 1, 2, 3, 4, 5, 6].map((i) => (
        <div key={i} className="h-24 bg-card border border-border rounded-2xl" />
      ))}
    </div>
  );
}
