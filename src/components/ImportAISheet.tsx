import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Check } from "lucide-react";
import { BottomSheet } from "@/components/BottomSheet";
import { matchNewRecommendation } from '@/lib/place-identity.functions';
import {
  applyEntries,
  applyRecs,
  checkReplaceRun,
  classifyDayDuplicates,
  prepareDayReplace,
  prepareReplaceRows,
  replaceDayEntries,
  ReplaceTransportError,
  type ReplacePrep,
  type ReplaceRow,
  defaultIcon,
  normalizeName,
  parseAIResponse,
  type DupInfo,
  type ParsedEntry,
  type ParsedRec,
  type PlaceLookup,
} from "@/lib/ai-import";
import { createDaySnapshot, defaultSnapshotName, pruneSnapshots } from "@/hooks/use-day-snapshots";
import { generateRecsPrompt } from "@/lib/export-to-ai";
import { skippedNoteHe } from "@/lib/ai-json";
import { AI_CHAT_TARGETS, groupEntriesByDay, IMPORT_SHEET_HEADER, IMPORT_STEPS, stopsCountHe } from "@/lib/ai-import-steps";
import { hebDate } from "@/lib/format";
import { supabase } from "@/integrations/supabase/client";
import { isRecPlaceDuplicateError, REC_DUPLICATE_MESSAGE } from "@/lib/rec-duplicate";
import { savedPlaceMap, type SavedPlaceRec } from "@/lib/saved-place-link";

/** This trip's saved places, for saved_place_id in the answer (only these ids can link). */
async function fetchTripSavedPlaces(tripId: string): Promise<SavedPlaceRec[]> {
  const { data, error } = await supabase
    .from("recommendations")
    .select("id, name, city, latitude, longitude, google_maps_url")
    .eq("trip_id", tripId);
  if (error) throw error;
  return (data ?? []).map((r) => ({
    id: r.id, name: r.name, city: r.city,
    latitude: r.latitude == null ? null : Number(r.latitude),
    longitude: r.longitude == null ? null : Number(r.longitude),
    google_maps_url: r.google_maps_url,
  }));
}

async function fetchDayEntries(dayId: string) {
  const { data, error } = await supabase
    .from("day_entries")
    .select("title, time_of_day")
    .eq("day_id", dayId);
  if (error) throw error;
  return data ?? [];
}


type DayLite = { id: string; day_number: number; date: string; city_label?: string | null };

export function ImportAISheet({
  open,
  onOpenChange,
  tripId,
  days,
  mode = "full",
  fixedDayNumber,
  existingRecNames = [],
  getPrompt,
  promptKey = "default",
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  tripId: string;
  days: DayLite[];
  mode?: "full" | "day" | "recs";
  fixedDayNumber?: number;
  existingRecNames?: string[];
  /** Builds the request copied in step 1. Defaults to the recommendations request. */
  getPrompt?: () => Promise<string>;
  /** Separates the cached request of sheets that share a mode (e.g. the first-plan brief). */
  promptKey?: string;
}) {
  const qc = useQueryClient();
  const matchRec = useServerFn(matchNewRecommendation);

  const [text, setText] = useState("");
  const [entries, setEntries] = useState<ParsedEntry[]>([]);
  const [recs, setRecs] = useState<ParsedRec[]>([]);
  const [entrySel, setEntrySel] = useState<boolean[]>([]);
  const [recSel, setRecSel] = useState<boolean[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [skippedNotes, setSkippedNotes] = useState<string[]>([]);
  const [enrich, setEnrich] = useState(true);
  const [busy, setBusy] = useState(false);
  const [promptCopied, setPromptCopied] = useState(false);
  const [tab, setTab] = useState<"itinerary" | "recs">(mode === "recs" ? "recs" : "itinerary");
  const [dupInfo, setDupInfo] = useState<DupInfo[]>([]);
  const [loadingDay, setLoadingDay] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [applyNotice, setApplyNotice] = useState<string | null>(null);
  // Replace mode (single-day only)
  const [replaceMode, setReplaceMode] = useState(false);
  const [dayRows, setDayRows] = useState<Array<{ title: string | null; time_of_day: string | null }>>([]);
  const [confirm, setConfirm] = useState<{ prep: ReplacePrep; added: number } | null>(null);
  // One prepared attempt: same request id + same payload for any retry (no re-run of Google).
  const pendingRef = useRef<{ requestId: string; fingerprint: string; rows: ReplaceRow[] } | null>(null);
  const [uncertain, setUncertain] = useState(false);
  const [modeLoading, setModeLoading] = useState(false);
  // Bumped on every reset; late async results compare against it and bail.
  const reqRef = useRef(0);

  const isDayMode = mode === "day";
  const targetDayId = isDayMode ? days[0]?.id ?? null : null;

  function resetDupState() {
    reqRef.current++;
    setDupInfo([]);
    setLoadingDay(false);
    setLoadError(null);
    setApplyNotice(null);
    setReplaceMode(false);
    setDayRows([]);
    setConfirm(null);
    pendingRef.current = null;
    setUncertain(false);
    setModeLoading(false);
  }

  useEffect(() => {
    if (!open) {
      setText("");
      setEntries([]);
      setRecs([]);
      setError(null);
      setSkipped(0);
      setBusy(false);
      setPromptCopied(false);
      setTab(mode === "recs" ? "recs" : "itinerary");
      resetDupState();
    }
  }, [open, mode]);

  // Switching day/trip discards any preview built for the previous one.
  useEffect(() => {
    setEntries([]);
    setRecs([]);
    setError(null);
    resetDupState();
  }, [targetDayId, tripId]);

  const existing = useMemo(
    () => new Set(existingRecNames.map((n) => normalizeName(n))),
    [existingRecNames]
  );

  const dayIdByNumber = useMemo(() => {
    const m = new Map<number, string>();
    for (const d of days) m.set(d.day_number, d.id);
    return m;
  }, [days]);

  const dayLabel = (n: number) => {
    const d = days.find((x) => x.day_number === n);
    return d ? `יום ${n}${d.city_label ? ` · ${d.city_label}` : ""}` : `יום ${n}`;
  };

  async function handleParse() {
    const req = ++reqRef.current;
    setDupInfo([]);
    setApplyNotice(null);
    setLoadError(null);
    const allowed =
      mode === "day" && fixedDayNumber != null ? [fixedDayNumber] : days.map((d) => d.day_number);
    const dayByDate = Object.fromEntries(days.map((d) => [d.date, d.day_number]));
    const res = parseAIResponse(text, allowed, { dayByDate, loose: true });
    setSkipped(res.skipped);
    setSkippedNotes(skippedNoteHe(res.skippedBy));
    if (res.error) {
      setError(res.error);
      setEntries([]);
      setRecs([]);
      return;
    }
    setError(null);
    const parsedEntries = mode === "recs" ? [] : res.entries;

    let dups: DupInfo[] = parsedEntries.map(() => ({ exact: null, otherTime: false }));
    if (isDayMode && targetDayId && parsedEntries.length) {
      setLoadingDay(true);
      try {
        const rows = await fetchDayEntries(targetDayId);
        if (req !== reqRef.current) return;
        setDayRows(rows);
        dups = classifyDayDuplicates(parsedEntries, rows);
      } catch (err) {
        console.error("[ImportAISheet] day load failed", err);
        if (req === reqRef.current) setLoadError("לא הצלחנו לטעון את תחנות היום לבדיקת כפילויות.");
        return;
      } finally {
        if (req === reqRef.current) setLoadingDay(false);
      }
    }

    setDupInfo(dups);
    setEntries(parsedEntries);
    setRecs(res.recs);
    setEntrySel(dups.map((d) => d.exact === null));
    setRecSel(res.recs.map((r) => !existing.has(normalizeName(r.name))));
    setTab(parsedEntries.length ? "itinerary" : "recs");
  }

  // Stops are never auto-assigned to a Google search result; missing locations stay visible.

  // Recommendation matching requires an explicit saved pin; no free-text geocoding.
  // Per import at most five sequential searches; all other rows remain pin-only.
  let recommendationRequests = 0;
  const recommendationLookup: PlaceLookup = async (query, rec) => {
    if (!rec || recommendationRequests >= 5) return null;
    recommendationRequests++;
    try {
      const match = await matchRec({ data: { tripId, name: query, latitude: rec.latitude, longitude: rec.longitude, google_maps_url: rec.google_maps_url } });
      const p = match.proposed;
      if (!p) return null;
      return { latitude: p.latitude, longitude: p.longitude, address: null, city: null, google_maps_url: null, photo_url: null, rating: null, ratingCount: null, provider_place_id: p.id };
    } catch { return null; }
  };

  const selectedEntries = entries.filter((_, i) => entrySel[i]);
  const selectedRecs = recs.filter((_, i) => recSel[i]);
  const totalSelected = selectedEntries.length + selectedRecs.length;

  // Any change to the selection or preview invalidates an open confirmation.
  useEffect(() => {
    if (!busy) {
      setConfirm(null);
      if (!uncertain) pendingRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entrySel, entries, enrich]);

  async function switchMode(next: boolean) {
    if (next === replaceMode || busy || !targetDayId) return;
    setApplyNotice(null);
    if (!next) {
      const d = classifyDayDuplicates(entries, dayRows);
      setReplaceMode(false);
      setDupInfo(d);
      // Keep the user's manual checks; only newly detected duplicates default off.
      setEntrySel((prev) => d.map((x, i) => (x.exact === null ? prev[i] ?? true : false)));
      return;
    }
    const req = reqRef.current;
    setModeLoading(true);
    try {
      const prep = await prepareDayReplace(targetDayId);
      if (req !== reqRef.current) return;
      // Only stops that will survive (protected) count as existing duplicates.
      const d = classifyDayDuplicates(entries, prep.protected);
      setReplaceMode(true);
      setDupInfo(d);
      // Keep the user's manual checks; only newly detected duplicates default off.
      setEntrySel((prev) => d.map((x, i) => (x.exact === null ? prev[i] ?? true : false)));
    } catch (err) {
      console.error("[ImportAISheet] prepare failed", err);
      if (req === reqRef.current) setApplyNotice("לא הצלחנו לבדוק את תחנות היום. נסו שוב.");
    } finally {
      if (req === reqRef.current) setModeLoading(false);
    }
  }

  async function openConfirm() {
    if (!targetDayId || busy || !selectedEntries.length) return;
    const req = reqRef.current;
    setBusy(true);
    setApplyNotice(null);
    try {
      const prep = await prepareDayReplace(targetDayId);
      if (req !== reqRef.current) return;
      const d = classifyDayDuplicates(entries, prep.protected);
      const newDup = d.map((f, i) => f.exact !== null && f.exact !== dupInfo[i]?.exact);
      setDupInfo(d);
      if (newDup.some(Boolean)) {
        setEntrySel((s) => s.map((v, i) => (newDup[i] ? false : v)));
        setApplyNotice("נמצאו כפילויות חדשות מול תחנות שנשמרות. הן בוטלו מהבחירה — בדקו ואשרו שוב.");
        return;
      }
      setConfirm({ prep, added: selectedEntries.length });
    } catch (err) {
      console.error("[ImportAISheet] prepare failed", err);
      if (req === reqRef.current) setApplyNotice("לא הצלחנו לבדוק את תחנות היום. הבחירה נשמרה — נסו שוב.");
    } finally {
      setBusy(false);
    }
  }

  function finishReplace(r: { removed: number; kept: number; added: number }) {
    qc.invalidateQueries({ queryKey: ["day-entries"] });
    qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
    qc.invalidateQueries({ queryKey: ["day-snapshots"] });
    if (targetDayId) void pruneSnapshots(targetDayId).catch(() => {});
    pendingRef.current = null;
    setUncertain(false);
    toast.success(`תכנון היום הוחלף: נוספו ${r.added}, הוסרו ${r.removed}, נשמרו ${r.kept}`, {
      description: "נשמרה נקודת שחזור — אפשר לחזור אחורה מ'גרסאות היום'",
    });
    onOpenChange(false);
  }

  function handleDayChanged() {
    pendingRef.current = null;
    setUncertain(false);
    setConfirm(null);
    setReplaceMode(false);
    void switchModeFresh();
  }

  async function switchModeFresh() {
    // Re-enter replace mode against the current day state; user must confirm again.
    if (!targetDayId) return;
    try {
      const prep = await prepareDayReplace(targetDayId);
      const d = classifyDayDuplicates(entries, prep.protected);
      setReplaceMode(true);
      setDupInfo(d);
    } catch {
      /* keep notice below */
    }
    setApplyNotice("היום השתנה מאז האישור. בדקו את התצוגה ואשרו שוב.");
  }

  async function runReplace() {
    if (!targetDayId || !confirm || busy) return;
    const req = reqRef.current;
    setBusy(true);
    setApplyNotice(null);
    try {
      if (!pendingRef.current) {
        const places = savedPlaceMap(await fetchTripSavedPlaces(tripId));
        const rows = await prepareReplaceRows(selectedEntries, undefined, places);
        if (req !== reqRef.current) return;
        pendingRef.current = { requestId: crypto.randomUUID(), fingerprint: confirm.prep.fingerprint, rows };
      }
      const p = pendingRef.current;
      const out = await replaceDayEntries({
        dayId: targetDayId,
        fingerprint: p.fingerprint,
        requestId: p.requestId,
        rows: p.rows,
        snapshotName: `לפני החלפת יום · ${defaultSnapshotName("manual").split(" · ")[1] ?? ""}`,
      });
      if (out.status === "done" || out.status === "already_applied") return finishReplace(out);
      if (out.status === "day_changed") return handleDayChanged();
      if (out.status === "in_progress") {
        setUncertain(true);
        setApplyNotice("ההחלפה עדיין בתהליך. בדקו סטטוס בעוד רגע.");
        return;
      }
      pendingRef.current = null;
      setConfirm(null);
      setApplyNotice("הבקשה לא תאמה ניסיון קודם. אשרו שוב.");
    } catch (err) {
      console.error("[ImportAISheet] replace failed", err);
      if (err instanceof ReplaceTransportError) {
        setUncertain(true);
        setApplyNotice("החיבור נקטע — לא ידוע אם ההחלפה בוצעה. בדקו סטטוס לפני כל פעולה.");
      } else {
        pendingRef.current = null;
        setConfirm(null);
        setApplyNotice("ההחלפה נכשלה. היום נשאר כפי שהיה.");
      }
    } finally {
      setBusy(false);
    }
  }

  async function checkStatus() {
    const p = pendingRef.current;
    if (!targetDayId || !p || busy) return;
    setBusy(true);
    try {
      const { status: st, result } = await checkReplaceRun(targetDayId, p.requestId);
      if (st === "done") {
        return finishReplace(result ?? { added: p.rows.length, removed: 0, kept: 0 });
      }
      if (st === "day_changed") return handleDayChanged();
      setApplyNotice(
        st === "pending"
          ? "ההחלפה עדיין בתהליך. בדקו שוב בעוד רגע."
          : "ההחלפה לא בוצעה. אפשר לנסות שוב — אותה בקשה בדיוק תישלח."
      );
      if (st === "absent") setUncertain(false);
    } catch (err) {
      console.error("[ImportAISheet] status check failed", err);
      setApplyNotice("לא הצלחנו לבדוק את הסטטוס — עדיין לא ידוע אם ההחלפה בוצעה. נסו לבדוק שוב.");
    } finally {
      setBusy(false);
    }
  }

  async function handleApply() {
    if (!totalSelected || busy) return;
    setBusy(true);
    let entriesSaved = 0;
    try {
      // Day mode: re-read the target day right before writing (UI guard only).
      if (isDayMode && targetDayId) {
        const req = reqRef.current;
        let rows: Array<{ title: string | null; time_of_day: string | null }>;
        try {
          rows = await fetchDayEntries(targetDayId);
        } catch (err) {
          console.error("[ImportAISheet] recheck failed", err);
          if (req === reqRef.current) setApplyNotice("לא הצלחנו לבדוק את תחנות היום. הבחירה נשמרה — נסו שוב.");
          return;
        }
        if (req !== reqRef.current) return;
        const fresh = classifyDayDuplicates(entries, rows);
        const newDup = fresh.map((f, i) => f.exact !== null && f.exact !== dupInfo[i]?.exact);
        if (newDup.some(Boolean)) {
          setDupInfo(fresh);
          setEntrySel((s) => s.map((v, i) => (newDup[i] ? false : v)));
          setApplyNotice("נמצאו כפילויות חדשות ביום מאז התצוגה המקדימה. הן בוטלו מהבחירה — בדקו ואשרו שוב.");
          return;
        }
        setDupInfo(fresh);
      }
      setApplyNotice(null);

      // Restore point per affected day, before anything is written.
      const affectedDayIds = Array.from(
        new Set(selectedEntries.map((e) => dayIdByNumber.get(e.day_number)).filter(Boolean))
      ) as string[];
      let snapshotted = 0;
      for (const id of affectedDayIds) {
        try {
          await createDaySnapshot({ dayId: id, tripId, reason: "ai_import" });
          snapshotted++;
        } catch (err) {
          console.error("[ImportAISheet] snapshot failed", err);
        }
      }

      const places = selectedEntries.some((e) => e.saved_place_id) ? savedPlaceMap(await fetchTripSavedPlaces(tripId)) : undefined;
      const addedEntries = await applyEntries(selectedEntries, dayIdByNumber, undefined, places);
      entriesSaved = addedEntries;
      const addedRecs = await applyRecs(tripId, selectedRecs, enrich ? recommendationLookup : undefined);

      qc.invalidateQueries({ queryKey: ["day-entries"] });
      qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
      qc.invalidateQueries({ queryKey: ["day-snapshots"] });
      qc.invalidateQueries({ queryKey: ["recs"] });

      toast.success(
        `נוספו ${addedEntries} פעילויות ו-${addedRecs} המלצות`.replace(" ו-0 המלצות", "").replace("נוספו 0 פעילויות ו", "נוספו"),
        snapshotted ? { description: "נשמרה נקודת שחזור — אפשר לחזור אחורה מ'גרסאות היום'" } : undefined
      );

      onOpenChange(false);
    } catch (e) {
      console.error("[ImportAISheet] apply failed", e);
      if (isRecPlaceDuplicateError(e)) {
        // The recommendations insert is one statement: none of them were added.
        qc.invalidateQueries({ queryKey: ["day-entries"] });
        qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
        qc.invalidateQueries({ queryKey: ["recs"] });
        toast.error(`${REC_DUPLICATE_MESSAGE} — ההמלצות לא נוספו`, {
          description: entriesSaved > 0
            ? `${entriesSaved} פעילויות כבר נשמרו. הסירו את המקום שכבר שמור מהבחירה ונסו שוב רק עם ההמלצות.`
            : "הסירו מהבחירה את המקום שכבר שמור ונסו שוב.",
        });
        return;
      }
      toast.error("השמירה נכשלה");
    } finally {
      setBusy(false);
    }
  }

  // Prepared when the sheet opens, so a tap copies at once (clipboard needs the tap's gesture).
  const promptQuery = useQuery({
    queryKey: ["ai-import-prompt", mode, promptKey, tripId, days.map((d) => d.id).join(",")],
    queryFn: () => (getPrompt ? getPrompt() : generateRecsPrompt(tripId)),
    enabled: open && !!tripId,
    staleTime: 30_000,
  });

  function copyPrompt(openUrl?: string) {
    const prompt = promptQuery.data;
    if (!prompt) return;
    navigator.clipboard
      .writeText(prompt)
      .then(() => {
        setPromptCopied(true);
        toast.success(IMPORT_STEPS.copied);
      })
      .catch((e) => {
        console.error("[ImportAISheet] copy prompt failed", e);
        toast.error(IMPORT_STEPS.copyFailed);
      });
    if (openUrl) window.open(openUrl, "_blank", "noopener");
  }

  const dayGroups = useMemo(() => groupEntriesByDay(entries, days, hebDate), [entries, days]);
  const header = IMPORT_SHEET_HEADER[mode];

  const hasResults = entries.length > 0 || recs.length > 0;

  return (
    <BottomSheet open={open} onOpenChange={onOpenChange}>
      <div className="pb-2 text-right">
        <div className="text-lg font-semibold">{header.title}</div>
        <div className="text-[13px] text-muted-foreground mt-0.5">{header.subtitle}</div>

        {!hasResults && (
          <>
            <div className="mt-4 text-[14px] font-medium">{IMPORT_STEPS.copy}</div>
            <div className="mt-0.5 text-[12px] text-muted-foreground">{IMPORT_STEPS.copyHint}</div>
            {promptQuery.isError ? (
              <div role="alert" className="mt-2 text-[13px] text-[color:var(--accent-2)]">
                {IMPORT_STEPS.promptFailed}{" "}
                <button type="button" className="underline" onClick={() => void promptQuery.refetch()}>
                  נסו שוב
                </button>
              </div>
            ) : (
              <>
                <div className="mt-2 grid grid-cols-3 gap-2">
                  {AI_CHAT_TARGETS.map((t) => (
                    <button
                      key={t.url}
                      type="button"
                      onClick={() => copyPrompt(t.url)}
                      disabled={!promptQuery.data}
                      className="h-12 rounded-xl bg-[color:var(--accent)] text-white font-medium text-[14px] disabled:opacity-50"
                    >
                      {promptQuery.data ? `${t.label} ↗` : IMPORT_STEPS.preparing}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => copyPrompt()}
                  disabled={!promptQuery.data}
                  className="mt-2 h-11 w-full rounded-xl border border-border bg-card text-[13px] disabled:opacity-50"
                >
                  {promptCopied ? IMPORT_STEPS.copied : IMPORT_STEPS.copyOnly}
                </button>
              </>
            )}

            <div className="mt-4 text-[14px] font-medium">{IMPORT_STEPS.send}</div>
            <div className="mt-0.5 text-[12px] text-muted-foreground">{IMPORT_STEPS.sendHint}</div>

            <div className="mt-4 text-[14px] font-medium">{IMPORT_STEPS.paste}</div>
            <textarea
              dir="auto"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                resetDupState();
              }}
              placeholder={IMPORT_STEPS.placeholder}
              aria-label={IMPORT_STEPS.paste}
              className="mt-2 w-full h-44 rounded-xl bg-[color:var(--surface-2)] border border-border p-3 text-[13px] outline-none"
            />
            {error && (
              <div className="mt-2 text-[13px] text-[color:var(--accent-2)]">{error}</div>
            )}
            {loadError && (
              <div role="alert" className="mt-2 text-[13px] text-[color:var(--accent-2)]">{loadError}</div>
            )}
            <button
              type="button"
              onClick={handleParse}
              disabled={!text.trim() || loadingDay}
              className="mt-3 w-full h-12 rounded-xl bg-[color:var(--accent)] text-white font-medium text-[14px] disabled:opacity-50"
            >
              {loadingDay ? "בודק את תחנות היום…" : loadError ? "נסה שוב" : IMPORT_STEPS.check}
            </button>
          </>
        )}

        {hasResults && (
          <>
            {mode !== "recs" && (
              <div className="mt-3 flex gap-2">
                <button
                  type="button"
                  onClick={() => setTab("itinerary")}
                  className={
                    "flex-1 h-9 rounded-full text-[13px] border " +
                    (tab === "itinerary"
                      ? "bg-[color:var(--accent)] text-white border-transparent"
                      : "bg-surface border-border")
                  }
                >
                  מסלול ({entries.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab("recs")}
                  className={
                    "flex-1 h-9 rounded-full text-[13px] border " +
                    (tab === "recs"
                      ? "bg-[color:var(--accent)] text-white border-transparent"
                      : "bg-surface border-border")
                  }
                >
                  המלצות ({recs.length})
                </button>
              </div>
            )}

            {isDayMode && entries.length > 0 && (
              <div className="mt-4">
                <div className="text-[14px] font-medium">איך לשלב את התכנון החדש ביום הזה?</div>
                <div
                  className="mt-2 flex flex-col gap-2 sm:flex-row"
                  role="radiogroup"
                  aria-label="אופן הייבוא"
                >
                  {([false, true] as const).map((v) => {
                    const selected = replaceMode === v;
                    return (
                      <button
                        key={String(v)}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={busy || modeLoading || uncertain}
                        onClick={() => void switchMode(v)}
                        className={
                          "flex min-h-11 flex-1 items-start gap-2.5 rounded-xl border p-3 text-right disabled:opacity-60 " +
                          (selected
                            ? "border-[color:var(--accent)] bg-[color:var(--surface-2)]"
                            : "border-border bg-surface")
                        }
                      >
                        <span
                          aria-hidden="true"
                          className={
                            "mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border " +
                            (selected
                              ? "border-[color:var(--accent)] bg-[color:var(--accent)] text-[color:var(--accent-foreground)]"
                              : "border-border-strong")
                          }
                        >
                          {selected && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium text-[14px]">
                            {v ? "החלפת התכנון" : "הוספת תחנות"}
                          </span>
                          <span className="mt-0.5 block text-[12px] leading-relaxed text-muted-foreground">
                            {v
                              ? "התחנות שתבחרו יחליפו את התכנון הקיים. תחנות מלון ותחנות המקושרות להמלצות שסומנו כמוזמנות יישמרו."
                              : "התכנון הקיים נשאר. נוסיף אליו את התחנות שתבחרו."}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
                {replaceMode && (
                  <div className="mt-2 text-[12px] text-muted-foreground">
                    בחרו את כל התחנות שתרצו בתכנון המעודכן, לא רק את השינויים.
                  </div>
                )}
              </div>
            )}

            <div className="mt-3 max-h-[46vh] overflow-y-auto space-y-2">
              {tab === "itinerary" &&
                (entries.length === 0 ? (
                  <div className="text-[13px] text-muted-foreground py-6 text-center">
                    לא נמצאו פעילויות מסלול בתשובה
                  </div>
                ) : (
                  dayGroups.map((g) => (
                    <section key={g.day_number} aria-label={g.label} className="space-y-2">
                      <div className="sticky top-0 z-[1] flex items-baseline justify-between gap-2 bg-surface py-1">
                        <span className="text-[13px] font-semibold">{g.label}</span>
                        <span className="text-[12px] text-muted-foreground">{stopsCountHe(g.items.length)}</span>
                      </div>
                      {g.items.map(({ entry: e, index: i }) => (
                      <label
                        key={`${e.day_number}-${i}`}
                        className="flex items-start gap-2.5 rounded-xl border border-border bg-card p-3"
                      >
                        <input
                          type="checkbox"
                          checked={!!entrySel[i]}
                          onChange={(ev) =>
                            setEntrySel((s) => s.map((v, j) => (j === i ? ev.target.checked : v)))
                          }
                          className="mt-1 w-4 h-4 shrink-0"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2 flex-wrap">
                            <span>{e.icon_emoji ?? defaultIcon(e.entry_type)}</span>
                            <span className="font-medium text-[14px]">{e.title}</span>
                            {e.time_of_day ? (
                              <span className="rounded-full bg-[color:var(--surface-2)] text-[11px] px-2 py-0.5">
                                {e.time_of_day}
                              </span>
                            ) : (
                              <span className="rounded-full bg-[color:var(--surface-2)] text-[11px] px-2 py-0.5 text-muted-foreground">
                                ללא שעה
                              </span>
                            )}
                          </span>
                          {e.location_name && (
                            <span className="block text-[12px] text-muted-foreground mt-0.5">
                              📍 {e.location_name}
                            </span>
                          )}
                          {dupInfo[i]?.exact && (
                            <span className="block text-[12px] font-medium text-[color:var(--accent-2)] mt-0.5">
                              {dupInfo[i]!.exact === "existing"
                                ? replaceMode ? "כבר קיים בתחנה שנשמרת" : "כבר קיים ביום"
                                : "מופיע פעמיים בייבוא"}
                            </span>
                          )}
                          {dupInfo[i]?.otherTime && (
                            <span className="block text-[12px] text-muted-foreground mt-0.5">
                              ⚠️ שם זהה קיים בשעה אחרת
                            </span>
                          )}
                          {e.description && (
                            <span className="block text-[12px] text-muted-foreground mt-0.5 line-clamp-2">
                              💬 {e.description}
                            </span>
                          )}
                        </span>
                      </label>
                      ))}
                    </section>
                  ))
                ))}

              {tab === "recs" &&
                (recs.length === 0 ? (
                  <div className="text-[13px] text-muted-foreground py-6 text-center">
                    לא נמצאו המלצות בתשובה
                  </div>
                ) : (
                  recs.map((r, i) => {
                    const dup = existing.has(normalizeName(r.name));
                    return (
                      <label
                        key={`${r.name}-${i}`}
                        className="flex items-start gap-2.5 rounded-xl border border-border bg-card p-3"
                      >
                        <input
                          type="checkbox"
                          checked={!!recSel[i]}
                          onChange={(ev) =>
                            setRecSel((s) => s.map((v, j) => (j === i ? ev.target.checked : v)))
                          }
                          className="mt-1 w-4 h-4 shrink-0"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-2 flex-wrap">
                            <span>{r.type === "food" ? "🍜" : r.type === "hotel" ? "🏨" : "⛩"}</span>
                            <span className="font-medium text-[14px]">{r.name}</span>
                            {dup && (
                              <span className="rounded-full bg-[color:var(--surface-2)] text-[11px] px-2 py-0.5">
                                כבר קיים ברשימה
                              </span>
                            )}
                          </span>
                          <span className="block text-[12px] text-muted-foreground mt-0.5">
                            {r.city ?? "ללא עיר"}
                            {r.booking_deadline ? ` · 🎟 להזמין עד ${r.booking_deadline}` : ""}
                          </span>
                          {r.notes && (
                            <span className="block text-[12px] text-muted-foreground mt-0.5 line-clamp-2">
                              💬 {r.notes}
                            </span>
                          )}
                        </span>
                      </label>
                    );
                  })
                ))}
            </div>

            {tab === "itinerary" && entries.length > 0 && (
              <div className="mt-2 text-[12px] text-muted-foreground">
                🕐 הפריטים ימוזגו למסלול הקיים לפי שעות. פריט ללא שעה יישאר אחרי הפריט שלפניו.
              </div>
            )}

            {skipped > 0 && (
              <div className="mt-2 text-[12px] text-muted-foreground">
                {skippedNotes.join(" ")}
              </div>
            )}

            {isDayMode ? (
              <label className="mt-3 flex items-start gap-2.5 rounded-xl border border-border bg-surface p-3 text-[13px]">
                <input
                  type="checkbox"
                  checked={enrich}
                  onChange={(e) => setEnrich(e.target.checked)}
                  className="mt-1 w-4 h-4 shrink-0"
                />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-[14px]">התאמת המלצות לעסק ב־Google</span>
                  <span className="mt-0.5 block text-[12px] text-muted-foreground">
                    רק להמלצות עם מיקום מצורף, ורק בהתאמה ודאית. תחנות ביום לא משויכות אוטומטית.
                  </span>
                </span>
              </label>
            ) : (
              <label className="mt-3 flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={enrich}
                  onChange={(e) => setEnrich(e.target.checked)}
                  className="w-4 h-4"
                />
                התאמת המלצות עם מיקום מצורף לעסק ב־Google (רק בהתאמה ודאית)
              </label>
            )}

            <div className="mt-3 flex flex-col gap-2">
              {applyNotice && (
                <div role="alert" className="text-[13px] text-[color:var(--accent-2)]">{applyNotice}</div>
              )}
              {replaceMode && recs.length > 0 && (
                <div className="text-[12px] text-muted-foreground">במצב החלפה רק תחנות היום מוחלפות — המלצות לא ייובאו.</div>
              )}
              {replaceMode && confirm && (
                <div className="rounded-xl border border-border bg-[color:var(--surface-2)] p-3 text-[13px] space-y-1">
                  <div className="font-medium">
                    {dayLabel(fixedDayNumber ?? days[0]?.day_number ?? 0)} · {days[0]?.date}
                  </div>
                  <div>
                    יוסרו {confirm.prep.remove_count} · יישמרו {confirm.prep.keep_count} · יתווספו {confirm.added}
                  </div>
                  <div className="text-[12px] text-muted-foreground">
                    לפני ההחלפה יישמר גיבוי שאפשר לשחזר דרך ׳גרסאות היום׳.
                  </div>
                  {confirm.prep.protected.length > 0 && (
                    <ul className="text-[12px] text-muted-foreground">
                      {confirm.prep.protected.map((p) => (
                        <li key={p.id}>
                          {p.reason === "hotel" ? "🏨 נשמר (מלון)" : "🎟 נשמר (הוזמן)"}: {p.title}
                          {p.time_of_day ? ` · ${p.time_of_day}` : ""}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {replaceMode ? (
                uncertain ? (
                  <button
                    type="button"
                    onClick={() => void checkStatus()}
                    disabled={busy}
                    className="h-12 rounded-xl bg-[color:var(--accent)] text-white font-medium text-[14px] disabled:opacity-50"
                  >
                    {busy ? "בודק…" : "בדוק סטטוס"}
                  </button>
                ) : confirm ? (
                  <button
                    type="button"
                    onClick={() => void runReplace()}
                    disabled={busy || !selectedEntries.length}
                    className="h-12 rounded-xl bg-[color:var(--accent-2)] text-white font-medium text-[14px] disabled:opacity-50"
                  >
                    {busy ? "מחליף…" : "אשר והחלף את התכנון"}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void openConfirm()}
                    disabled={busy || !selectedEntries.length}
                    className="h-12 rounded-xl bg-[color:var(--accent)] text-white font-medium text-[14px] disabled:opacity-50"
                  >
                    {busy ? "בודק…" : "בדיקת החלפת היום"}
                  </button>
                )
              ) : (
              <button
                type="button"
                onClick={handleApply}
                disabled={!totalSelected || busy}
                className="h-12 rounded-xl bg-[color:var(--accent)] text-white font-medium text-[14px] disabled:opacity-50"
              >
                {busy
                  ? "מוסיף…"
                  : isDayMode
                    ? `הוסף ${totalSelected} תחנות ליום הקיים`
                    : `הוסף ${totalSelected} פריטים`}
              </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setEntries([]);
                  setRecs([]);
                  setError(null);
                  resetDupState();
                }}
                disabled={busy}
                className="h-11 rounded-xl bg-surface border border-border text-[14px]"
              >
                חזור להדבקה
              </button>
            </div>
          </>
        )}
      </div>
    </BottomSheet>
  );
}

export default ImportAISheet;
