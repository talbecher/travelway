import { useEffect, useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, FileText, History, Link as LinkIcon, MapPin, X } from "lucide-react";
import { Drawer } from "vaul";

export const OPEN_QUICK_EXPENSE_EVENT = "open-quick-expense";
/** Optional prefill: the place name and the saved recommendation to link (no place search). */
export type QuickExpensePrefill = { placeName: string; recId: string };
export function openQuickExpense(prefill?: QuickExpensePrefill) {
  if (typeof window !== "undefined")
    window.dispatchEvent(new CustomEvent(OPEN_QUICK_EXPENSE_EVENT, { detail: prefill ?? null }));
}
import { supabase } from "@/integrations/supabase/client";
import { getActiveTripId, CATEGORY_LABELS } from "@/lib/constants";
import { todayLocal } from "@/lib/format";
import { useActiveTripId } from "@/hooks/use-active-trip";
import {
  useBaseCurrency,
  useTargetCurrency,
  useConversion,
  conversionLabel,
  NO_RATE_MESSAGE,
} from "@/lib/currency";
import { BottomSheet, BottomSheetFooter, useSheetClose, useSheetDirty } from "./BottomSheet";
import { DateField } from "./DateField";
import { categoryToRecType, saveRecommendation } from "@/lib/recommendations";
import { isRecPlaceDuplicateError, RecDuplicateError } from "@/lib/rec-duplicate";
import { parseLatLngFromMapsUrl } from "@/lib/coords";
import { toast } from "sonner";
import { assertOnline } from "@/hooks/use-online";
import { Button } from "@/components/ui/button";
import { PlacesSearch, type SelectedPlace } from "./PlacesSearch";
import { useRecs } from "@/hooks/use-trip";
import { NearbyExpenseChips, type NearbyPick } from "./NearbyExpenseChips";
import { categoryAfterPick, coordsMapsUrl, recTypeToExpenseCategory } from "@/lib/nearby-expense";
import {
  clearDraft,
  draftDiffers,
  draftToRestore,
  loadDraft,
  restoredCurrency,
  saveDraft,
  type QuickExpenseDraftValues,
} from "@/lib/quick-expense-draft";

const GOOGLE_PROVIDER = "google";

/** Link to an existing trip rec by Google place id; create only if none exists (also on unique-index race). */
async function findOrCreateGoogleRec(input: {
  type: "food" | "attraction" | "hotel";
  name: string;
  place: SelectedPlace & { placeId: string };
}): Promise<string> {
  const tripId = getActiveTripId();
  const find = async () => {
    const { data, error } = await supabase
      .from("recommendations")
      .select("id")
      .eq("trip_id", tripId)
      .eq("provider", GOOGLE_PROVIDER)
      .eq("provider_place_id", input.place.placeId)
      .maybeSingle();
    if (error) throw error;
    return data?.id ?? null;
  };
  const existing = await find();
  if (existing) return existing;
  try {
    return await saveRecommendation({
      type: input.type,
      name: input.name,
      city: input.place.city,
      address: input.place.address,
      google_maps_url: input.place.google_maps_url,
      latitude: input.place.latitude,
      longitude: input.place.longitude,
      provider: GOOGLE_PROVIDER,
      provider_place_id: input.place.placeId,
    });
  } catch (e) {
    if ((e as { code?: string })?.code === "23505") {
      const again = await find();
      if (again) return again;
    }
    // never surface the raw database error for an already-saved place
    if (isRecPlaceDuplicateError(e)) throw new RecDuplicateError(null);
    throw e;
  }
}

export function GlobalFab() {
  const [open, setOpen] = useState(false);
  const [prefill, setPrefill] = useState<QuickExpensePrefill | null>(null);
  // Bumped by "נקה" on the draft row: remounts the form empty.
  const [draftReset, setDraftReset] = useState(0);
  const tripId = useActiveTripId();
  useEffect(() => {
    const h = (e: Event) => {
      setPrefill((e as CustomEvent<QuickExpensePrefill | null>).detail ?? null);
      setOpen(true);
    };
    window.addEventListener(OPEN_QUICK_EXPENSE_EVENT, h);
    return () => window.removeEventListener(OPEN_QUICK_EXPENSE_EVENT, h);
  }, []);
  return (
    <BottomSheet
      open={open}
      onOpenChange={setOpen}
      description="פרטי ההוצאה"
      contentClassName="sm:mx-auto sm:max-w-lg"
      bodyClassName="px-3 sm:px-4"
      handleOnly
    >
      {/* Remount per trip and per opening so the currency never carries over. */}
      <QuickExpenseForm
        key={`${tripId}-${open}-${prefill?.recId ?? ""}-${draftReset}`}
        prefill={prefill}
        onDone={() => setOpen(false)}
        onDiscardDraft={() => { clearDraft(); setDraftReset((n) => n + 1); }}
      />
    </BottomSheet>
  );
}

type Category = "food" | "attraction" | "transport" | "shopping" | "accommodation" | "other";

function QuickExpenseForm({
  onDone,
  onDiscardDraft,
  prefill,
}: {
  onDone: () => void;
  onDiscardDraft: () => void;
  prefill?: QuickExpensePrefill | null;
}) {
  const qc = useQueryClient();
  const { data: recs = [], isSuccess: recsLoaded } = useRecs();
  const requestClose = useSheetClose();
  const prefillRec = prefill ? recs.find((r) => r.id === prefill.recId) : undefined;
  // Existing category ↔ rec-type mapping only; otherwise the form keeps its usual default.
  const prefillCategory = prefillRec
    ? (Object.keys(CATEGORY_LABELS).find((c) => categoryToRecType(c) === prefillRec.type) as Category | undefined)
    : undefined;
  const amountInputRef = useRef<HTMLInputElement>(null);
  const base = useBaseCurrency();
  const target = useTargetCurrency();
  const conv = useConversion();
  // The values a fresh form opens with; the guard and the draft compare against these.
  const [defaults] = useState<QuickExpenseDraftValues>(() => ({
    amount: "",
    // Default to the target currency when it differs from the base currency.
    currency: conv.sameCurrency ? "BASE" : "TARGET",
    category: prefillCategory ?? "food",
    locationName: prefill?.placeName ?? "",
    mapsUrl: prefillRec?.google_maps_url ?? "",
    linkedRecId: prefill?.recId ?? null,
    description: "",
    date: todayLocal(),
  }));
  // A recent draft of this trip, unless the form was opened with values from outside ("היינו כאן").
  const [restored] = useState(() =>
    draftToRestore(loadDraft(), { tripId: getActiveTripId(), hasPrefill: !!prefill, now: Date.now() }),
  );
  const start: QuickExpenseDraftValues = restored
    ? { ...restored, currency: restoredCurrency(restored.currency, conv.sameCurrency) }
    : defaults;
  const [amount, setAmount] = useState(start.amount);
  const [currency, setCurrency] = useState<"BASE" | "TARGET">(start.currency);
  const [category, setCategory] = useState<Category>(start.category as Category);
  const [description, setDescription] = useState(start.description);
  const [locationName, setLocationName] = useState(start.locationName);
  const [mapsUrl, setMapsUrl] = useState(start.mapsUrl);
  const [saveToRecs, setSaveToRecs] = useState(false);
  // Selection-derived link/location. Cleared whenever the user edits name or link.
  const [linkedRecId, setLinkedRecId] = useState<string | null>(start.linkedRecId);
  const [googlePick, setGooglePick] = useState<(SelectedPlace & { placeId: string }) | null>(null);
  const [showGoogle, setShowGoogle] = useState(false);
  const q = locationName.trim().toLowerCase();
  const recMatches =
    !linkedRecId && !googlePick && q.length >= 2
      ? recs.filter((r) => r.name.toLowerCase().includes(q)).slice(0, 5)
      : [];
  // "לידך עכשיו": chip highlight, and whether the user picked a category themselves.
  const [nearbyKey, setNearbyKey] = useState<string | null>(null);
  const [categoryChosen, setCategoryChosen] = useState(false);
  const clearSelection = () => { setLinkedRecId(null); setGooglePick(null); setNearbyKey(null); };
  const pickNearby = (pick: NearbyPick) => {
    setShowGoogle(false);
    if (pick.kind === "here") {
      clearSelection();
      setLocationName("מיקום נוכחי");
      setMapsUrl(coordsMapsUrl(pick.point));
    } else if (pick.kind === "saved") {
      setLocationName(pick.name);
      setMapsUrl(pick.mapsUrl);
      setGooglePick(null);
      setLinkedRecId(pick.recId);
      setCategory((c) => categoryAfterPick<Category>(c, categoryChosen, recTypeToExpenseCategory(pick.recType)));
    } else {
      setLocationName(pick.name);
      setMapsUrl(pick.mapsUrl);
      setLinkedRecId(null);
      setGooglePick({
        name: pick.name,
        address: pick.shortAddress ?? "",
        latitude: pick.point.lat,
        longitude: pick.point.lng,
        google_maps_url: pick.mapsUrl,
        photo_url: null,
        city: null,
        rating: null,
        userRatingCount: null,
        placeId: pick.placeId,
      });
      setCategory((c) => categoryAfterPick<Category>(c, categoryChosen, pick.category));
    }
    setNearbyKey(pick.key);
  };
  const [date, setDate] = useState(start.date);

  const values: QuickExpenseDraftValues = { amount, currency, category, locationName, mapsUrl, linkedRecId, description, date };
  // Closing (handle, X, backdrop, back) with anything typed asks "לצאת בלי לשמור?".
  useSheetDirty(draftDiffers(values, defaults));
  // Draft: every change after opening is kept (memory + sessionStorage); back to the defaults clears it.
  const valuesKey = JSON.stringify(values);
  const firstValues = useRef(valuesKey);
  useEffect(() => {
    if (valuesKey === firstValues.current) return;
    firstValues.current = "";
    const v = JSON.parse(valuesKey) as QuickExpenseDraftValues;
    if (draftDiffers(v, defaults)) saveDraft({ ...v, tripId: getActiveTripId(), savedAt: Date.now() });
    else clearDraft();
  }, [valuesKey, defaults]);
  // A restored link to a recommendation that no longer exists is dropped (the name stays).
  useEffect(() => {
    if (restored?.linkedRecId && recsLoaded && linkedRecId === restored.linkedRecId && !recs.some((r) => r.id === linkedRecId)) {
      setLinkedRecId(null);
    }
  }, [restored, recsLoaded, recs, linkedRecId]);
  // Amount first: focused on open with the decimal keyboard (as in the calculator).
  useEffect(() => {
    const id = requestAnimationFrame(() => amountInputRef.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(id);
  }, []);

  const recType = categoryToRecType(category);

  const mut = useMutation({
    mutationFn: async () => {
      const n = Number(amount);
      if (!n || n <= 0) throw new Error("סכום לא תקין");
      const useTarget = currency === "TARGET" && !conv.sameCurrency;
      if (useTarget && (!conv.rate || conv.rate <= 0)) throw new Error(NO_RATE_MESSAGE);
      const amount_ils = useTarget ? n / conv.rate! : n;
      const amount_foreign = useTarget ? n : null;

      let linkedId: string | null = linkedRecId;
      if (!linkedId && saveToRecs && recType && locationName.trim() && googlePick) {
        linkedId = await findOrCreateGoogleRec({ type: recType, name: locationName.trim(), place: googlePick });
        qc.invalidateQueries({ queryKey: ["recs"] });
      } else if (!linkedId && saveToRecs && recType && locationName.trim()) {
        linkedId = await saveRecommendation({
          type: recType,
          name: locationName.trim(),
          google_maps_url: mapsUrl || null,
        });
        // the recommendation now exists even if the expense insert below fails
        qc.invalidateQueries({ queryKey: ["recs"] });
      }

      const { error } = await supabase.from("expenses").insert({
        trip_id: getActiveTripId(),
        amount_ils,
        amount_foreign,
        foreign_currency: useTarget ? target : null,
        category,
        description: description.trim() || null,
        location_name: locationName.trim() || null,
        expense_date: date,
        linked_recommendation_id: linkedId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["expenses"] });
      qc.invalidateQueries({ queryKey: ["recs"] });
      clearDraft();
      toast.success("נשמר");
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const shownCurrency = currency === "BASE" ? base : target;
  const categoryLabel = (CATEGORY_LABELS as Record<string, string>)[category] ?? category;
  const rowLabel = "block text-xs text-muted-foreground";
  const rowInput =
    "h-9 min-w-0 w-full border-0 bg-transparent px-0 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring rounded-sm";

  return (
    <form
      id="quick-expense-form"
      onSubmit={(e) => { e.preventDefault(); if (!assertOnline()) return; mut.mutate(); }}
      className="min-w-0 max-w-full space-y-2.5 pb-3 [&_select]:text-base [&_textarea]:text-base"
    >
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
        <div className="min-w-0">
          <Drawer.Title className="text-xl font-bold leading-tight text-foreground">הוצאה מהירה</Drawer.Title>
          <p className="mt-1 text-sm text-muted-foreground">שמירה מהירה בזמן הטיול</p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={requestClose}
          aria-label="סגור הוצאה מהירה"
          data-testid="quick-expense-close"
          className="size-11 shrink-0 rounded-full p-0"
        >
          <span className="flex size-8 items-center justify-center rounded-full border border-border bg-surface">
            <X className="size-4" aria-hidden="true" />
          </span>
        </Button>
      </div>

      {restored && (
        <div
          role="status"
          data-testid="quick-expense-draft"
          className="flex min-w-0 items-center gap-2 rounded-xl border border-border bg-[color:var(--surface-2)] ps-3 text-sm text-foreground"
        >
          <History className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">המשך מהטיוטה</span>
          <span aria-hidden="true" className="text-muted-foreground">·</span>
          <button
            type="button"
            onClick={onDiscardDraft}
            data-testid="quick-expense-draft-clear"
            className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full px-3 font-medium text-[color:var(--accent)] outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            נקה
          </button>
        </div>
      )}

      <div>
        <div
          className="cursor-text rounded-2xl bg-primary p-3 text-primary-foreground shadow-[var(--shadow-sm)]"
          onClick={() => amountInputRef.current?.focus()}
        >
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <label htmlFor="quick-expense-amount" className="text-sm font-medium">סכום ההוצאה</label>
            <div
              className="flex shrink-0 gap-1 rounded-xl bg-foreground/15 p-0.5"
              role="group"
              aria-label="בחירת מטבע"
              onClick={(e) => e.stopPropagation()}
            >
              {[{ k: "BASE" as const, v: base }, ...(!conv.sameCurrency ? [{ k: "TARGET" as const, v: target }] : [])].map((o) => (
                <button
                  key={o.k}
                  type="button"
                  onClick={() => setCurrency(o.k)}
                  aria-pressed={currency === o.k}
                  className={`min-h-11 min-w-14 rounded-lg px-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-primary-foreground ${
                    currency === o.k ? "bg-surface text-primary" : "text-primary-foreground"
                  }`}
                >
                  {o.v}
                </button>
              ))}
            </div>
          </div>
          <div dir="ltr" className="mt-1 flex min-w-0 items-baseline justify-center gap-1.5 overflow-hidden">
            <input
              ref={amountInputRef}
              id="quick-expense-amount"
              aria-label="סכום ההוצאה"
              type="number"
              step="0.01"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className={`no-number-spin [field-sizing:content] w-auto min-w-[2ch] max-w-full rounded-md border-0 bg-transparent px-0 text-center font-bold leading-none text-primary-foreground outline-none placeholder:text-primary-foreground/60 focus-visible:ring-2 focus-visible:ring-primary-foreground ${amount.length > 13 ? "text-2xl" : amount.length > 9 ? "text-3xl" : amount.length > 6 ? "text-4xl" : "text-6xl"}`}
            />
          </div>
        </div>
        {currency === "TARGET" && !conv.sameCurrency && (
          <p className="mt-2 break-words px-1 text-xs leading-5 text-muted-foreground">
            {conv.rate ? `יומר לפי ${conversionLabel(conv)}` : NO_RATE_MESSAGE}
          </p>
        )}
      </div>

      <div className="min-w-0">
        <span id="quick-expense-category-label" className={`${rowLabel} px-1`}>קטגוריה</span>
        <div
          role="group"
          aria-labelledby="quick-expense-category-label"
          className="-mx-3 mt-1 flex min-w-0 gap-1.5 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:-mx-4 sm:px-4"
        >
          {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
            <button
              key={k}
              type="button"
              aria-pressed={category === k}
              data-category={k}
              onClick={() => { setCategory(k as Category); setCategoryChosen(true); }}
              className={`min-h-11 shrink-0 rounded-full border px-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                category === k
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-surface text-foreground"
              }`}
            >
              {v}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5">
        <div className="min-w-0 rounded-2xl border border-border bg-surface px-3 py-2.5">
          <span className={rowLabel}>תאריך</span>
          <div className="mt-1 min-w-0">
            <DateField value={date} onChange={setDate} labelFormat="dd.MM.yyyy" className="!px-1.5 !text-sm [&>span]:!gap-1 [&>span>span]:!text-clip [&>span>span]:!overflow-visible" />
          </div>
        </div>
      </div>

      <div className="divide-y divide-border rounded-2xl border border-border bg-surface">
        <label className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-2.5 px-3 py-2">
          <FileText className="mt-1 size-5 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0">
            <span className={rowLabel}>תיאור</span>
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={1}
              placeholder="לא חובה"
              className="mt-1 min-h-8 max-h-28 min-w-0 w-full resize-none overflow-y-auto break-words rounded-sm border-0 bg-transparent px-0 py-1 text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring" />
          </span>
        </label>
        <label className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5 px-3 py-2">
          <MapPin className="size-5 shrink-0 text-primary" aria-hidden="true" />
          <span className="min-w-0">
            <span className={rowLabel}>מקום</span>
            <input value={locationName} onChange={(e) => { setLocationName(e.target.value); clearSelection(); }}
              placeholder="לא חובה" className={`mt-1 ${rowInput} min-h-11`} />
          </span>
        </label>
        {/* Hidden when the form opened with a place already filled in ("היינו כאן"). */}
        {!prefill && <NearbyExpenseChips recs={recs} selectedKey={nearbyKey} onPick={pickNearby} />}
        {(recMatches.length > 0 || linkedRecId || !googlePick) && (
          <div className="space-y-1.5 px-3 py-2">
            {linkedRecId ? (
              <div className="mr-8 text-xs text-success">מקושר להמלצה שמורה</div>
            ) : (
              <>
                {recMatches.length > 0 && (
                  <div className="mr-8 flex flex-wrap gap-1.5" aria-label="המלצות שמורות">
                    {recMatches.map((r) => (
                      <button key={r.id} type="button"
                        onClick={() => {
                          setLocationName(r.name);
                          setMapsUrl(r.google_maps_url ?? "");
                          setGooglePick(null);
                          setLinkedRecId(r.id);
                          setShowGoogle(false);
                          setNearbyKey(null);
                        }}
                        className="min-h-9 max-w-full truncate rounded-full border border-border bg-background px-3 text-xs">
                        {r.name}
                      </button>
                    ))}
                  </div>
                )}
                {showGoogle ? (
                  <div className="mr-8">
                    <PlacesSearch fieldProfile="expense" placeholder="חיפוש ב-Google…" autoFocus
                      onSelect={(p) => {
                        if (!p.placeId) return;
                        setLocationName(p.name);
                        setMapsUrl(p.google_maps_url);
                        setLinkedRecId(null);
                        setGooglePick({ ...p, placeId: p.placeId });
                        setShowGoogle(false);
                        setNearbyKey(null);
                      }} />
                  </div>
                ) : (
                  <button type="button" onClick={() => setShowGoogle(true)}
                    className="mr-8 min-h-9 text-xs text-primary underline-offset-2 hover:underline">
                    חפש ב-Google
                  </button>
                )}
              </>
            )}
          </div>
        )}
        <div className="px-3 py-2">
          <label className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-2.5">
            <LinkIcon className="size-5 shrink-0 text-primary" aria-hidden="true" />
            <span className="min-w-0">
              <span className={rowLabel}>Google Maps</span>
              <input type="url" value={mapsUrl} onChange={(e) => { setMapsUrl(e.target.value); clearSelection(); }} dir="ltr"
                placeholder="https://maps.app.goo.gl/..."
                className={`mt-1 ${rowInput} min-h-11 text-left`} />
            </span>
          </label>
          {mapsUrl.trim() && (
            parseLatLngFromMapsUrl(mapsUrl) || googlePick
              ? <div className="mr-8 mt-1 break-words text-xs text-success">מיקום זוהה</div>
              : <div className="mr-8 mt-1 break-words text-xs text-primary">לא זוהה מיקום — לא יופיע במפה</div>
          )}
        </div>
      </div>

      <p className="mt-3 break-words px-1 text-xs leading-5 text-muted-foreground">
        אפשר לשמור עכשיו ולהשלים פרטים אחר כך
      </p>

      {googlePick && recType && !linkedRecId && !saveToRecs && (
        <p className="break-words px-1 text-xs leading-5 text-muted-foreground">
          לשמירת המקום והמיקום גם בהמלצות, סמנו שמור גם בהמלצות
        </p>
      )}

      {recType && locationName.trim() && !linkedRecId && (
        <label className="flex min-h-12 min-w-0 items-center gap-3 px-1 text-sm">
          <input type="checkbox" checked={saveToRecs} onChange={(e) => setSaveToRecs(e.target.checked)}
            className="size-5 shrink-0 accent-primary" />
          <span className="min-w-0 break-words">שמור גם בהמלצות</span>
        </label>
      )}

      <BottomSheetFooter>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            form="quick-expense-form"
            size="lg"
            disabled={mut.isPending}
            className="h-12 min-w-[12rem] flex-1 rounded-xl text-base"
          >
            <Check aria-hidden="true" />
            {mut.isPending ? "שומר..." : "שמור הוצאה"}
          </Button>
          <div className="min-w-0 shrink-0 text-left" aria-live="polite">
            <div dir="ltr" className="break-all text-lg font-bold text-foreground">
              {amount ? `${amount} ${shownCurrency}` : `— ${shownCurrency}`}
            </div>
            <div className="text-xs text-muted-foreground">{categoryLabel}</div>
          </div>
        </div>
      </BottomSheetFooter>
    </form>
  );
}
