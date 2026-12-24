import { useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Map as MapIcon, Search } from "lucide-react";
import { BottomSheet } from "@/components/BottomSheet";
import { PlaceMapSheet } from "@/components/PlaceMapSheet";
import { supabase } from "@/integrations/supabase/client";
import { useActiveTripId } from "@/hooks/use-active-trip";
import { useActiveVersion } from "@/hooks/use-versions";
import { useDays, useRecs, useExpenses } from "@/hooks/use-trip";
import { useDocuments } from "@/hooks/use-documents";
import { hebDate } from "@/lib/format";
import { formatMoney, useBaseCurrency } from "@/lib/currency";
import { assertOnline } from "@/hooks/use-online";
import { isQuotaExceeded, QUOTA_MESSAGES } from "@/lib/google-quota";
import { autocompletePlaces, getPlaceDetails, type PlaceSuggestion } from "@/lib/places.functions";
import { searchPlace, type SearchPlace } from "@/lib/search-place";

type Hit = {
  id: string;
  group: "recs" | "itinerary" | "documents" | "expenses";
  icon: string;
  title: string;
  subtitle: string;
  go: () => void;
  /** Located places only: opens the map with the saved recommendations around it. */
  place?: SearchPlace | null;
};

/** One Google search, made by a tap for exactly this text. */
type GoogleSearch = {
  term: string;
  token: string;
  items: PlaceSuggestion[];
  status: "loading" | "ready" | "error" | "quota";
  /** The result whose details are loading / failed to load. */
  picking?: string | null;
  pickError?: string | null;
};

const GROUP_LABEL: Record<Hit["group"], string> = {
  itinerary: "מסלול",
  recs: "מקומות שמורים",
  documents: "מסמכים",
  expenses: "הוצאות",
};

type EntryHit = {
  id: string;
  day_id: string;
  entry_type: string;
  title: string;
  location_name: string | null;
  time_of_day: string | null;
  latitude?: number | null;
  longitude?: number | null;
  google_maps_url?: string | null;
  linked_recommendation_id?: string | null;
};

export function GlobalSearch({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const [q, setQ] = useState("");
  const navigate = useNavigate();
  const tripId = useActiveTripId();
  const { version } = useActiveVersion(tripId);
  const { data: days = [] } = useDays();
  const { data: recs = [], isSuccess: recsLoaded } = useRecs();
  const { data: expenses = [] } = useExpenses();
  const { data: documents = [] } = useDocuments(tripId);
  const baseCurrency = useBaseCurrency();
  const [mapPlace, setMapPlace] = useState<SearchPlace | null>(null);
  const [google, setGoogle] = useState<GoogleSearch | null>(null);
  const googleSeq = useRef(0);
  const autocomplete = useServerFn(autocompletePlaces);
  const details = useServerFn(getPlaceDetails);

  const { data: entries = [] } = useQuery<EntryHit[]>({
    queryKey: ["global-search-entries", tripId, version?.id ?? null, "located"],
    enabled: !!tripId && !!version?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("day_entries")
        .select("id, day_id, entry_type, title, location_name, time_of_day, latitude, longitude, google_maps_url, linked_recommendation_id, itinerary_days!inner(trip_id, version_id)")
        .eq("itinerary_days.trip_id", tripId)
        .eq("itinerary_days.version_id", version!.id);
      if (error) throw error;
      return (data ?? []) as unknown as EntryHit[];
    },
  });

  const term = q.trim().toLowerCase();

  const hits = useMemo<Hit[]>(() => {
    if (term.length < 2) return [];
    const has = (...vals: Array<string | null | undefined>) =>
      vals.some((v) => (v ?? "").toLowerCase().includes(term));
    const out: Hit[] = [];

    for (const e of entries) {
      if (!has(e.title, e.location_name)) continue;
      const day = days.find((d) => d.id === e.day_id);
      out.push({
        id: `e-${e.id}`,
        group: "itinerary",
        icon: "🗓",
        title: e.title,
        subtitle: [day ? `יום ${day.day_number}` : null, day ? hebDate(day.date) : null, e.time_of_day?.slice(0, 5)]
          .filter(Boolean)
          .join(" · "),
        go: () => {
          onOpenChange(false);
          if (day) navigate({ to: "/itinerary/$dayId", params: { dayId: day.id } });
        },
        place: searchPlace(
          { ...e, id: `e-${e.id}`, type: e.entry_type, subtitle: e.location_name, recId: e.linked_recommendation_id ?? null },
          recs.find((r) => r.id === e.linked_recommendation_id),
        ),
      });
    }

    for (const r of recs) {
      if (!has(r.name, r.city, r.notes)) continue;
      out.push({
        id: `r-${r.id}`,
        group: "recs",
        icon: r.type === "food" ? "🍜" : r.type === "hotel" ? "🏨" : "⛩",
        title: r.name ?? "",
        subtitle: r.city ?? "",
        go: () => {
          onOpenChange(false);
          navigate({ to: "/recommendations" });
        },
        place: searchPlace({ ...r, id: `r-${r.id}`, title: r.name, type: r.type === "hotel" ? "hotel_checkin" : r.type, subtitle: r.city, recId: r.id }),
      });
    }

    for (const d of documents) {
      if (!has(d.title, d.notes)) continue;
      out.push({
        id: `d-${d.id}`,
        group: "documents",
        icon: "📄",
        title: d.title,
        subtitle: d.valid_date ? hebDate(d.valid_date) : "",
        go: () => {
          onOpenChange(false);
          navigate({ to: "/documents" });
        },
      });
    }

    for (const x of expenses as Array<Record<string, string | number | null>>) {
      const label = String(x["description"] ?? x["location_name"] ?? "");
      if (!has(label, String(x["category"] ?? ""))) continue;
      out.push({
        id: `x-${x["id"]}`,
        group: "expenses",
        icon: "💸",
        title: label || "הוצאה",
        subtitle: formatMoney(Number(x["amount_ils"] ?? 0), baseCurrency),
        go: () => {
          onOpenChange(false);
          navigate({ to: "/budget" });
        },
      });
    }


    return out;
  }, [term, entries, days, recs, documents, expenses, baseCurrency, navigate, onOpenChange]);

  const groups = (["itinerary", "recs", "documents", "expenses"] as const)
    .map((g) => ({ key: g, items: hits.filter((h) => h.group === g).slice(0, 8) }))
    .filter((g) => g.items.length > 0);

  const googleTerm = q.trim();
  const shownGoogle = google?.term === googleTerm ? google : null;

  function openMap(place: SearchPlace) {
    setMapPlace(place);
    onOpenChange(false);
  }

  // Google is called only from these two taps: the search row, and picking one of its results.
  async function searchGoogle() {
    if (shownGoogle?.status === "loading" || !assertOnline()) return;
    const my = ++googleSeq.current;
    const base = { term: googleTerm, token: crypto.randomUUID().replace(/-/g, ""), items: [] };
    setGoogle({ ...base, status: "loading" });
    let next: GoogleSearch = { ...base, status: "error" };
    try {
      const r = await autocomplete({ data: { input: base.term, sessionToken: base.token } });
      next = r.error
        ? { ...base, status: isQuotaExceeded(r) ? "quota" : "error" }
        : { ...base, status: "ready", items: r.suggestions };
    } catch {
      // Shown as a failed search; the row stays available for another tap.
    }
    if (my === googleSeq.current) setGoogle(next);
  }

  async function pickGoogle(s: PlaceSuggestion) {
    if (!shownGoogle || shownGoogle.picking || !assertOnline()) return;
    const my = googleSeq.current;
    setGoogle({ ...shownGoogle, picking: s.placeId, pickError: null });
    let message = "לא הצלחנו לטעון את המקום. נסו שוב";
    try {
      // "expense" profile: name and location only, no photo.
      const r = await details({ data: { placeId: s.placeId, sessionToken: shownGoogle.token, profile: "expense" } });
      if (my !== googleSeq.current) return;
      const p = r.place;
      const place = p && searchPlace({ ...p, id: `g-${p.id}`, title: p.name || s.main, type: "attraction", subtitle: p.address || null, recId: null });
      // Details ended this Google session: another pick starts with a new token.
      const token = crypto.randomUUID().replace(/-/g, "");
      if (place) {
        setGoogle({ ...shownGoogle, token, picking: null });
        openMap(place);
        return;
      }
      if (isQuotaExceeded(r)) message = QUOTA_MESSAGES.search;
    } catch {
      if (my !== googleSeq.current) return;
    }
    setGoogle({ ...shownGoogle, picking: null, pickError: message });
  }

  return (
    <>
    <BottomSheet open={open} onOpenChange={onOpenChange} title="חיפוש">
      <div className="relative">
        <Search size={15} className="absolute top-1/2 -translate-y-1/2 right-3 text-muted-foreground" />
        <input
          autoFocus
          value={q}
          onChange={(e) => { googleSeq.current++; setGoogle(null); setQ(e.target.value); }}
          placeholder="חפש מקום, פריט במסלול, מסמך או הוצאה"
          className="w-full h-11 rounded-xl bg-[color:var(--surface-2)] border border-border pr-9 pl-3 text-sm outline-none focus:border-[color:var(--accent)]"
        />
      </div>

      <div className="mt-3 space-y-4 pb-2">
        {term.length < 2 ? (
          <p className="text-[12px] text-muted-foreground text-center py-6">הקלד לפחות 2 תווים</p>
        ) : groups.length === 0 ? (
          <p className="text-[12px] text-muted-foreground text-center py-6">לא נמצאו תוצאות בטיול</p>
        ) : (
          groups.map((g) => (
            <div key={g.key}>
              <div className="text-[11px] text-muted-foreground mb-1.5">{GROUP_LABEL[g.key]}</div>
              <div className="space-y-1.5">
                {g.items.map((h) => (
                  <div key={h.id} className="flex items-stretch rounded-xl border border-border bg-background">
                  <button
                    type="button"
                    onClick={h.go}
                    className="min-w-0 flex-1 text-right flex items-center gap-2.5 rounded-xl p-2.5"
                  >
                    <span className="text-lg shrink-0">{h.icon}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-medium truncate">{h.title}</span>
                      {h.subtitle && (
                        <span className="block text-[11px] text-muted-foreground truncate">{h.subtitle}</span>
                      )}
                    </span>
                  </button>
                  {h.place && (
                    <button
                      type="button"
                      onClick={() => openMap(h.place!)}
                      aria-label={`${h.title} במפה`}
                      className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl border-r border-border px-3 text-[12px] font-medium text-[color:var(--accent-text)]"
                    >
                      <MapIcon size={15} aria-hidden /> מפה
                    </button>
                  )}
                  </div>
                ))}
              </div>
            </div>
          ))
        )}

        {term.length >= 2 && (
          <div data-google-search>
            {(!shownGoogle || shownGoogle.status === "error") && (
              <button
                type="button"
                onClick={() => void searchGoogle()}
                className="flex min-h-12 w-full items-center gap-2.5 rounded-xl border border-dashed border-border px-2.5 text-right text-[14px]"
              >
                <Search size={16} className="shrink-0 text-[color:var(--accent-text)]" aria-hidden />
                <span className="min-w-0 flex-1 truncate">חפש את <bdi className="font-medium">{googleTerm}</bdi> ב-Google</span>
              </button>
            )}
            {shownGoogle && (
              <div aria-live="polite">
                {shownGoogle.status === "loading" && <p className="py-3 text-center text-[12px] text-muted-foreground">מחפש ב-Google…</p>}
                {shownGoogle.status === "error" && <p className="pt-2 text-center text-[12px] text-[color:var(--accent-2)]" role="alert">החיפוש ב-Google נכשל. הקישו שוב לניסיון נוסף</p>}
                {shownGoogle.status === "quota" && <p className="py-3 text-center text-[12px] text-[color:var(--accent-2)]" role="alert">{QUOTA_MESSAGES.search}</p>}
                {shownGoogle.pickError && <p className="pb-2 text-center text-[12px] text-[color:var(--accent-2)]" role="alert">{shownGoogle.pickError}</p>}
                {shownGoogle.status === "ready" && (
                  <>
                    <div className="mb-1.5 text-[11px] text-muted-foreground">Google</div>
                    {shownGoogle.items.length === 0 && <p className="py-3 text-center text-[12px] text-muted-foreground">לא נמצאו תוצאות ב-Google</p>}
                    <div className="space-y-1.5">
                      {shownGoogle.items.map((s) => (
                        <button
                          key={s.placeId}
                          type="button"
                          disabled={!!shownGoogle.picking}
                          onClick={() => void pickGoogle(s)}
                          className="flex min-h-12 w-full items-center gap-2.5 rounded-xl border border-border bg-background p-2.5 text-right disabled:opacity-60"
                        >
                          <span className="shrink-0 text-lg" aria-hidden>📍</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[14px] font-medium"><bdi>{s.main}</bdi></span>
                            {s.secondary && <span className="block truncate text-[11px] text-muted-foreground"><bdi>{s.secondary}</bdi></span>}
                          </span>
                          <span className="flex shrink-0 items-center gap-1 text-[12px] font-medium text-[color:var(--accent-text)]">
                            {shownGoogle.picking === s.placeId ? "טוען…" : <><MapIcon size={15} aria-hidden /> מפה</>}
                          </span>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </BottomSheet>
    {mapPlace && <PlaceMapSheet key={mapPlace.id} place={mapPlace} recs={recs} recsLoaded={recsLoaded} onClose={() => setMapPlace(null)} />}
    </>
  );
}
