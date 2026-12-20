import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { toast } from "sonner";
import {
  ArrowLeft, ArrowRight, BedDouble, Building2, CalendarDays, Coins, Compass, MapPin, Pencil, Plane, Plus, Tag, Trash2, Users, Wallet,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { assertOnline } from "@/hooks/use-online";
import { useDays } from "@/hooks/use-trip";
import { setActiveTripId } from "@/lib/constants";
import { CURRENCIES, searchCountries, type Country } from "@/lib/countries";
import { addDaysISO, autoTitle, createTrip, tripDayCount } from "@/lib/trip-create";
import { CONNECT_CARDS } from "@/lib/ai-connect";
import { generatePlanningPrompt } from "@/lib/export-to-ai";
import {
  cityByDateFor, hotelInsertRows, tripNights, type CityNights, type WizardHotel,
} from "@/lib/trip-lodging";
import {
  CREATE_AT_STEP, NOTES_MAX, WIZARD_DEFAULTS, WIZARD_STEPS, clearWizardDraft, countryByCode, loadWizardDraft,
  restoredStep, saveWizardDraft, stepError, toCreateInput, wizardDraftToRestore, type WizardValues,
} from "@/lib/trip-wizard";
import { DateField } from "@/components/DateField";
import { LegalLinks } from "@/components/LegalLinks";
import { FeedbackLink } from "@/components/FeedbackLink";
import { PlacesSearch, type SelectedPlace } from "@/components/PlacesSearch";
import { ConnectCardView } from "@/components/AiConnectCard";
import { InitialPlanCard } from "@/components/InitialPlanCard";
import { ImportAISheet } from "@/components/ImportAISheet";
import { CreatingOverlay, FOOD_OPTIONS, Field, INTEREST_OPTIONS, OB_CSS, PACE_OPTIONS, Tile, flagEmoji } from "./ob-ui";

const TITLES: Record<number, { title: string; sub: string }> = {
  1: { title: "לאן נוסעים?", sub: "יעד ותאריכים, וממשיכים" },
  2: { title: "מי נוסע?", sub: "כמה אתם, תקציב ושם לטיול" },
  3: { title: "איך אתם אוהבים לטייל?", sub: "עוזר ל-AI להתאים לכם את המסלול. אפשר לדלג" },
  4: { title: "כבר סגרתם מלונות?", sub: "המלונות או הערים מסדרים את הימים לפי מקום. אפשר לדלג" },
  5: { title: "לחבר את ה-AI שלכם?", sub: "Claude או ChatGPT יקראו את הטיול ויציעו שינויים שתאשרו כאן" },
  6: { title: "לבנות מסלול ראשוני?", sub: "ה-AI ישבץ מקומות לפי הערים והמלונות. שום דבר לא משתנה בלי אישור שלכם" },
};

type Created = { tripId: string; hotelsFailed: boolean };

/**
 * Creating a trip, one screen at a time. RTL: "הבא" brings the next screen in from the left.
 * Every change is kept in a session draft, so a reload returns to the same screen. The trip is
 * created at the end of screen 4; screens 5–6 work on the trip that exists (never a second create).
 */
export function TripWizard() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const reduceMotion = useReducedMotion();
  const [v, setV] = useState<WizardValues>(WIZARD_DEFAULTS);
  const [dir, setDir] = useState<1 | -1>(1);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const moved = useRef(false);

  // Restore once the user is known (client only, so the server render never differs).
  useEffect(() => {
    if (!user || ready) return;
    const d = wizardDraftToRestore(loadWizardDraft(), { userId: user.id, now: Date.now() });
    if (d) {
      const { userId: _u, savedAt: _s, ...values } = d;
      if (values.createdTripId) setActiveTripId(values.createdTripId);
      setV({ ...values, step: restoredStep(values) });
    }
    setReady(true);
  }, [user, ready]);

  useEffect(() => {
    if (ready && user) saveWizardDraft({ ...v, userId: user.id, savedAt: Date.now() });
  }, [v, ready, user]);

  // Leaving the wizard after the trip exists (bottom nav, back) ends it: the next visit starts a
  // new trip instead of reopening screens 5–6 of this one. A reload does not run this.
  const createdRef = useRef("");
  createdRef.current = v.createdTripId;
  useEffect(() => () => {
    if (createdRef.current) clearWizardDraft();
  }, []);

  // Move focus to the new screen's heading (not on first paint).
  useEffect(() => {
    if (moved.current) headingRef.current?.focus();
  }, [v.step]);

  const country = countryByCode(v.countryCode);
  const set = (patch: Partial<WizardValues>) => {
    setError(null);
    setV((cur) => {
      const next = { ...cur, ...patch };
      if (!next.titleTouched) next.title = autoTitle(countryByCode(next.countryCode)?.he ?? "", next.startDate);
      return next;
    });
  };

  const create = useMutation({
    mutationFn: async (values: WizardValues): Promise<Created> => {
      const cityByDate = cityByDateFor(values.lodgingMode, values.startDate, values.endDate, values.hotels, values.cities);
      const { tripId } = await createTrip(supabase, toCreateInput(values), { cityByDate });
      // The trip exists from here on: record it first, so a failure below or a reload never creates it again.
      if (user) saveWizardDraft({ ...values, createdTripId: tripId, userId: user.id, savedAt: Date.now() });
      setV((cur) => ({ ...cur, createdTripId: tripId }));
      let hotelsFailed = false;
      if (values.lodgingMode === "hotels" && values.hotels.length > 0) {
        const { error } = await supabase.from("hotels").insert(hotelInsertRows(tripId, values.hotels));
        hotelsFailed = !!error;
      }
      return { tripId, hotelsFailed };
    },
    onSuccess: async ({ tripId, hotelsFailed }) => {
      setActiveTripId(tripId);
      await qc.invalidateQueries();
      if (hotelsFailed) toast.error("הטיול נוצר, אבל שמירת המלונות נכשלה. אפשר להוסיף אותם בדף המלונות");
      else toast.success("הטיול נוצר");
      go(CREATE_AT_STEP + 1);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  function go(step: number) {
    moved.current = true;
    setDir(step > v.step ? 1 : -1);
    setError(null);
    setV((cur) => ({ ...cur, step }));
  }

  function next(values: WizardValues = v) {
    const problem = stepError(values.step, values);
    if (problem) {
      setError(problem);
      return;
    }
    if (values.step === CREATE_AT_STEP && !values.createdTripId) {
      if (create.isPending || !assertOnline()) return;
      create.mutate(values);
      return;
    }
    go(values.step + 1);
  }

  /** "דלגו" on the style screen: the preferences go back to their defaults, then on as "הבא". */
  function skipStyle() {
    const values = { ...v, travelPace: WIZARD_DEFAULTS.travelPace, travelInterests: [], foodBudget: WIZARD_DEFAULTS.foodBudget, travelNotes: "" };
    setV(values);
    next(values);
  }

  /** "דלגו" on the lodging screen: no hotels and no cities, then the trip is created. */
  function skipLodging() {
    const values = { ...v, lodgingMode: "" as const, hotels: [], cities: [] };
    setV(values);
    next(values);
  }

  /** Leaves the wizard: the draft is done with. */
  function finish(to: "/" | "/itinerary") {
    clearWizardDraft();
    window.location.href = to;
  }

  const offset = reduceMotion ? 0 : 48;
  const variants = {
    enter: (d: number) => ({ x: d > 0 ? -offset : offset, opacity: 0 }),
    center: { x: 0, opacity: 1 },
    exit: (d: number) => ({ x: d > 0 ? offset : -offset, opacity: 0 }),
  };
  const head = TITLES[v.step] ?? TITLES[1];
  const busy = create.isPending;
  const created = !!v.createdTripId;
  const canGoBack = v.step > 1 && !(created && v.step <= CREATE_AT_STEP + 1);
  const [planShown, setPlanShown] = useState(false);

  const primary =
    v.step === CREATE_AT_STEP && !created ? { label: busy ? "יוצר..." : "צור את הטיול", onClick: () => next() }
    : v.step === 6 ? (planShown ? { label: "למסלול", onClick: () => finish("/itinerary") } : { label: "בנו לי מסלול", onClick: () => setPlanShown(true) })
    : { label: "הבא", onClick: () => next() };
  const secondary =
    v.step === 3 ? { label: "דלגו", onClick: skipStyle }
    : v.step === CREATE_AT_STEP && !created ? { label: "דלגו", onClick: skipLodging }
    : v.step === 5 ? { label: "לא עכשיו", onClick: () => go(6) }
    : v.step === 6 ? { label: "אחר כך", onClick: () => finish("/") }
    : null;

  return (
    <div className="ob-root -mx-4 min-w-0 space-y-4 px-4 pb-[calc(24px+env(safe-area-inset-bottom))] pt-5">
      <style>{OB_CSS}</style>

      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-medium text-[color:var(--ob-muted)]">
          <span>שלב {v.step} מתוך {WIZARD_STEPS}</span>
          {created && <span>הטיול נוצר ✓</span>}
        </div>
        <div
          className="h-1.5 overflow-hidden rounded-full bg-[color:var(--ob-line)]"
          role="progressbar" aria-valuemin={1} aria-valuemax={WIZARD_STEPS} aria-valuenow={v.step}
          aria-label={`שלב ${v.step} מתוך ${WIZARD_STEPS}`}
        >
          <div className="h-full rounded-full bg-[color:var(--ob-green)] transition-[width] duration-300"
            style={{ width: `${(v.step / WIZARD_STEPS) * 100}%` }} />
        </div>
      </div>

      <div className="overflow-hidden">
        <AnimatePresence mode="wait" custom={dir} initial={false}>
          <motion.div
            key={v.step}
            custom={dir}
            variants={variants}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ duration: reduceMotion ? 0 : 0.22, ease: "easeOut" }}
            className="space-y-4"
          >
            <header className="space-y-1">
              <h1 ref={headingRef} tabIndex={-1} className="text-[28px] font-bold text-[color:var(--ob-ink)] focus:outline-none">{head.title}</h1>
              <p className="text-sm text-[color:var(--ob-muted)]">{head.sub}</p>
            </header>
            {v.step === 1 && <StepWhere v={v} country={country} set={set} />}
            {v.step === 2 && <StepWho v={v} country={country} set={set} />}
            {v.step === 3 && <StepStyle v={v} set={set} />}
            {v.step === 4 && (created ? <p className="ob-card p-4 text-sm">הטיול כבר נוצר. מלונות נוספים מוסיפים בדף המלונות.</p> : <StepLodging v={v} set={set} />)}
            {v.step === 5 && <StepConnect />}
            {v.step === 6 && planShown && created && <StepPlan tripId={v.createdTripId} />}
          </motion.div>
        </AnimatePresence>
      </div>

      {error && <p role="alert" className="text-sm font-medium text-[color:var(--destructive)]">{error}</p>}

      <div className="space-y-2 pt-2">
        <button type="button" onClick={primary.onClick} disabled={busy}
          className="ob-cta flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-base font-semibold disabled:opacity-50">
          {primary.label}
          {!busy && <ArrowLeft size={18} aria-hidden="true" />}
        </button>
        <div className="grid grid-cols-2 gap-2">
          {canGoBack ? (
            <button type="button" onClick={() => go(v.step - 1)} disabled={busy}
              className="flex h-11 items-center justify-center gap-1 rounded-xl border border-[color:var(--ob-line)] text-sm font-medium text-[color:var(--ob-ink)]">
              <ArrowRight size={16} aria-hidden="true" /> הקודם
            </button>
          ) : v.step === 1 ? (
            <button type="button" onClick={() => navigate({ to: "/" })}
              className="h-11 text-sm font-medium text-[color:var(--ob-muted)]">
              ביטול
            </button>
          ) : <span />}
          {secondary ? (
            <button type="button" disabled={busy} onClick={secondary.onClick}
              className="h-11 text-sm font-medium text-[color:var(--ob-muted)]">
              {secondary.label}
            </button>
          ) : <span />}
        </div>
      </div>

      <p className="text-center text-xs text-[color:var(--ob-muted)]"><LegalLinks /></p>
      <div className="text-center text-[color:var(--ob-muted)]"><FeedbackLink /></div>
      {busy && <CreatingOverlay destination={country?.he ?? v.title.trim()} />}
    </div>
  );
}

type StepProps = { v: WizardValues; set: (p: Partial<WizardValues>) => void };

function StepWhere({ v, country, set }: StepProps & { country: Country | null }) {
  const [query, setQuery] = useState(country?.he ?? "");
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(!country);
  const results = searchCountries(country && query === country.he ? "" : query).slice(0, 8);
  const days = v.startDate && v.endDate ? tripDayCount(v.startDate, v.endDate) : 0;

  function pick(c: Country) {
    setQuery(c.he);
    setOpen(false);
    setEditing(false);
    set({ countryCode: c.code, ...(v.currencyTouched ? {} : { currency: c.currency ?? "" }) });
  }

  return (
    <>
      <section className={`ob-card p-4 ${country && !editing ? "ob-card-selected" : ""}`}>
        {country && !editing ? (
          <div className="flex items-center gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-[color:var(--ob-muted)]">היעד שלכם</div>
              <div className="break-words text-[30px] font-bold leading-tight text-[color:var(--ob-ink)]">{country.he}</div>
              <div className="mt-1 flex items-center gap-2 text-sm text-[color:var(--ob-muted)]">
                <span aria-hidden="true" className="text-lg leading-none">{flagEmoji(country.code)}</span>
                <span dir="ltr">{country.en}</span>
              </div>
            </div>
            <button type="button" onClick={() => setEditing(true)} aria-label="שינוי יעד"
              className="flex h-11 w-11 min-w-11 items-center justify-center rounded-full bg-[color:var(--ob-chip)] text-[color:var(--ob-ink)]">
              <Pencil size={18} />
            </button>
            <div aria-hidden="true" className="ob-stamp"><Plane size={18} /><span>TRAVEL</span></div>
          </div>
        ) : (
          <div>
            <label htmlFor="wz-country" className="text-sm font-semibold text-[color:var(--ob-ink)]">יעד</label>
            <div className="relative mt-2">
              <Compass size={18} aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[color:var(--ob-green)]" />
              <input
                id="wz-country"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  // Typing is not a selection; any change clears the previous pick.
                  if (v.countryCode) set({ countryCode: "" });
                  setOpen(true);
                }}
                onFocus={() => setOpen(true)}
                onBlur={() => setTimeout(() => setOpen(false), 150)}
                role="combobox" aria-expanded={open} aria-controls="wz-country-list" aria-autocomplete="list"
                placeholder="חפשו מדינה — יפן / Japan"
                className="ob-input" style={{ paddingInlineStart: 40 }}
              />
              {open && results.length > 0 && (
                <ul id="wz-country-list" role="listbox"
                  className="absolute z-20 mt-1 max-h-64 w-full overflow-auto rounded-xl border border-[color:var(--ob-line)] bg-popover shadow-md">
                  {results.map((c) => (
                    <li key={c.code} role="option" aria-selected={v.countryCode === c.code}>
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)}
                        className="flex h-11 w-full items-center justify-between gap-2 px-3 text-start text-sm hover:bg-muted">
                        <span className="truncate">{c.he}</span>
                        <span className="truncate text-xs text-muted-foreground" dir="ltr">{c.en}{c.currency ? ` · ${c.currency}` : ""}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="ob-card space-y-2.5 p-3">
        <div className="grid grid-cols-2 gap-2.5">
          <Tile label="תאריך התחלה" icon={<CalendarDays size={14} />}>
            <DateField value={v.startDate} onChange={(d) => set({ startDate: d })} placeholder="בחר תאריך" labelFormat="dd.MM.yyyy" className="px-1" />
          </Tile>
          <Tile label="תאריך סיום" icon={<CalendarDays size={14} />}>
            <DateField value={v.endDate} onChange={(d) => set({ endDate: d })} placeholder="בחר תאריך" min={v.startDate || undefined} labelFormat="dd.MM.yyyy" className="px-1" />
          </Tile>
        </div>
        {days > 0 && <p className="px-1 text-sm text-[color:var(--ob-muted)]">{days === 1 ? "יום אחד" : `${days} ימים`}</p>}
      </section>
    </>
  );
}

function StepWho({ v, country, set }: StepProps & { country: Country | null }) {
  const [currencyOpen, setCurrencyOpen] = useState(false);
  const suggest = country?.currency && v.currencyTouched && v.currency !== country.currency ? country.currency : null;
  return (
    <section className="ob-card space-y-2.5 p-3">
      <div className="grid grid-cols-2 gap-2.5">
        <Tile label="מספר מטיילים" icon={<Users size={14} />}>
          <div className="flex items-center justify-between gap-1">
            <button type="button" aria-label="פחות מטיילים" onClick={() => set({ travelers: Math.max(1, v.travelers - 1) })}
              className="h-11 min-h-0 w-11 rounded-lg text-lg text-[color:var(--ob-ink)]">−</button>
            <div className="flex-1 text-center font-semibold tabular-nums" aria-live="polite">{v.travelers}</div>
            <button type="button" aria-label="יותר מטיילים" onClick={() => set({ travelers: Math.min(10, v.travelers + 1) })}
              className="h-11 min-h-0 w-11 rounded-lg text-lg text-[color:var(--ob-ink)]">+</button>
          </div>
        </Tile>
        <Tile label="תקציב (ILS)" icon={<Wallet size={14} />} htmlFor="wz-budget">
          <input id="wz-budget" type="number" min={0} step={100} value={v.budget}
            onChange={(e) => set({ budget: Number(e.target.value) })} className="ob-input" />
        </Tile>
      </div>
      <div className="ob-tile">
        <div className="flex items-center gap-2">
          <Coins size={16} aria-hidden="true" className="text-[color:var(--ob-green)]" />
          <span className="text-xs font-medium text-[color:var(--ob-muted)]">מטבע יעד</span>
          <span className="flex-1 text-base font-semibold text-[color:var(--ob-ink)]" dir="ltr" style={{ textAlign: "end" }}>{v.currency || "—"}</span>
          <button type="button" onClick={() => setCurrencyOpen((o) => !o)} aria-expanded={currencyOpen || !v.currency}
            className="h-11 min-w-11 px-2 text-sm font-semibold text-[color:var(--ob-coral-text)]">שינוי</button>
        </div>
        {(currencyOpen || !v.currency) && (
          <select aria-label="מטבע יעד" value={v.currency} dir="ltr" className="ob-input mt-2"
            onChange={(e) => set({ currency: e.target.value, currencyTouched: true })}>
            <option value="" disabled>בחרו מטבע</option>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        )}
        {suggest && (
          <button type="button" onClick={() => set({ currency: suggest })}
            className="mt-1 min-h-11 text-start text-sm text-[color:var(--ob-coral-text)] underline">
            המטבע של {country?.he} הוא {suggest} — לעבור אליו?
          </button>
        )}
      </div>
      <Tile label="שם הטיול" icon={<Tag size={14} />} htmlFor="wz-title">
        <input id="wz-title" value={v.title} placeholder="למשל: איטליה 2027" className="ob-input"
          onChange={(e) => set({ title: e.target.value, titleTouched: true })} />
      </Tile>
      {v.titleTouched && country && (
        <button type="button" onClick={() => set({ titleTouched: false })}
          className="min-h-11 px-1 text-start text-sm text-[color:var(--ob-coral-text)] underline">
          להשתמש בשם האוטומטי ({autoTitle(country.he, v.startDate)})
        </button>
      )}
    </section>
  );
}

function StepStyle({ v, set }: StepProps) {
  const chip = (active: boolean) =>
    `rounded-full border text-[13px] font-medium transition-colors ${active ? "bg-[color:var(--ob-green)] text-[color:var(--ob-on-green)] border-transparent" : "bg-[color:var(--ob-card)] border-[color:var(--ob-line)] text-[color:var(--ob-ink)]"}`;
  return (
    <section className="ob-card space-y-4 p-4">
      <Field label="קצב הטיול">
        <div className="grid grid-cols-3 gap-2">
          {PACE_OPTIONS.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={v.travelPace === value} onClick={() => set({ travelPace: value })}
              className={`h-11 px-1 ${chip(v.travelPace === value)}`}>{label}</button>
          ))}
        </div>
      </Field>
      <Field label="מה אתם אוהבים">
        <div className="flex flex-wrap gap-2">
          {INTEREST_OPTIONS.map(([value, label]) => {
            const active = v.travelInterests.includes(value);
            return (
              <button key={value} type="button" aria-pressed={active}
                onClick={() => set({ travelInterests: active ? v.travelInterests.filter((i) => i !== value) : [...v.travelInterests, value] })}
                className={`h-11 px-3 ${chip(active)}`}>{label}</button>
            );
          })}
        </div>
      </Field>
      <Field label="תקציב אוכל ליום">
        <div className="grid grid-cols-3 gap-2">
          {FOOD_OPTIONS.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={v.foodBudget === value} onClick={() => set({ foodBudget: value })}
              className={`h-11 px-1 ${chip(v.foodBudget === value)}`}>{label}</button>
          ))}
        </div>
      </Field>
      <Field label="הערות למתכנן AI">
        <textarea value={v.travelNotes} rows={3} maxLength={NOTES_MAX}
          onChange={(e) => set({ travelNotes: e.target.value.slice(0, NOTES_MAX) })}
          placeholder="צמחונים, אוהבים לקום מוקדם, לא אוהבים מוזיאונים ארוכים..."
          className="ob-input h-auto resize-none py-2 text-sm" />
      </Field>
    </section>
  );
}


// ---------- screen 4: hotels or cities ----------
const newKey = () => Math.random().toString(36).slice(2, 10);

function StepLodging({ v, set }: StepProps) {
  const [searching, setSearching] = useState(false);
  const nights = tripNights(v.startDate, v.endDate);
  const setHotel = (key: string, patch: Partial<WizardHotel>) =>
    set({ hotels: v.hotels.map((h) => (h.key === key ? { ...h, ...patch } : h)) });
  const nextCheckin = () => {
    const last = [...v.hotels].map((h) => h.checkout).filter(Boolean).sort().pop();
    return last && last < v.endDate ? last : v.startDate;
  };
  const addHotel = (p?: SelectedPlace) => {
    setSearching(false);
    const h: WizardHotel = {
      key: newKey(), name: p?.name ?? "", city: p?.city ?? "", checkin: nextCheckin(), checkout: v.endDate,
      address: p?.address ?? "", mapsUrl: p?.google_maps_url ?? "", lat: p?.latitude ?? null, lng: p?.longitude ?? null, photoUrl: p?.photo_url ?? null,
    };
    set({ lodgingMode: "hotels", hotels: [...v.hotels, h] });
  };
  const setCity = (i: number, patch: Partial<CityNights>) => set({ cities: v.cities.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const used = v.cities.reduce((s, c) => s + (Number.isFinite(c.nights) ? c.nights : 0), 0);
  const choice = (active: boolean) =>
    `flex min-h-14 flex-1 items-center justify-center gap-2 rounded-2xl border px-3 text-sm font-semibold ${active ? "border-transparent bg-[color:var(--ob-green)] text-[color:var(--ob-on-green)]" : "border-[color:var(--ob-line)] bg-[color:var(--ob-card)] text-[color:var(--ob-ink)]"}`;

  return (
    <>
      <div className="flex gap-2">
        <button type="button" aria-pressed={v.lodgingMode === "hotels"} className={choice(v.lodgingMode === "hotels")}
          onClick={() => set({ lodgingMode: "hotels" })}>
          <BedDouble size={18} aria-hidden="true" /> יש לנו מלונות
        </button>
        <button type="button" aria-pressed={v.lodgingMode === "cities"} className={choice(v.lodgingMode === "cities")}
          onClick={() => set({ lodgingMode: "cities", cities: v.cities.length ? v.cities : [{ city: "", nights: Math.max(1, nights) }] })}>
          <Building2 size={18} aria-hidden="true" /> רק ערים ומספר לילות
        </button>
      </div>

      {v.lodgingMode === "hotels" && (
        <section className="space-y-3">
          {v.hotels.map((h) => (
            <div key={h.key} className="ob-card space-y-2.5 p-3">
              <div className="flex items-center gap-2">
                <input aria-label="שם המלון" value={h.name} placeholder="שם המלון" className="ob-input flex-1 font-semibold"
                  onChange={(e) => setHotel(h.key, { name: e.target.value })} />
                <button type="button" aria-label={`הסרת ${h.name || "המלון"}`} onClick={() => set({ hotels: v.hotels.filter((x) => x.key !== h.key) })}
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[color:var(--ob-muted)]">
                  <Trash2 size={18} />
                </button>
              </div>
              {h.address && <p dir="auto" className="flex items-center gap-1 px-1 text-xs text-[color:var(--ob-muted)]"><MapPin size={12} aria-hidden="true" />{h.address}</p>}
              <Tile label="עיר" icon={<Building2 size={14} />} htmlFor={`wz-hcity-${h.key}`}>
                <input id={`wz-hcity-${h.key}`} value={h.city} placeholder="למשל: טוקיו" className="ob-input"
                  onChange={(e) => setHotel(h.key, { city: e.target.value })} />
              </Tile>
              <div className="grid grid-cols-2 gap-2.5">
                <Tile label="הגעה" icon={<CalendarDays size={14} />}>
                  <DateField value={h.checkin} onChange={(d) => setHotel(h.key, { checkin: d })} placeholder="בחר תאריך"
                    min={v.startDate} max={v.endDate} labelFormat="dd.MM.yyyy" className="px-1" />
                </Tile>
                <Tile label="עזיבה" icon={<CalendarDays size={14} />}>
                  <DateField value={h.checkout} onChange={(d) => setHotel(h.key, { checkout: d })} placeholder="בחר תאריך"
                    min={h.checkin ? addDaysISO(h.checkin, 1) : v.startDate} max={v.endDate} labelFormat="dd.MM.yyyy" className="px-1" />
                </Tile>
              </div>
            </div>
          ))}
          {searching ? (
            <div className="ob-card space-y-2 p-3">
              <PlacesSearch onSelect={addHotel} placeholder="חפשו מלון..." autoFocus />
              <div className="flex gap-2">
                <button type="button" onClick={() => addHotel()} className="h-11 flex-1 text-sm font-medium text-[color:var(--ob-coral-text)] underline">הוספה בלי חיפוש</button>
                <button type="button" onClick={() => setSearching(false)} className="h-11 flex-1 text-sm text-[color:var(--ob-muted)]">ביטול</button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setSearching(true)}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border border-dashed border-[color:var(--ob-line)] text-sm font-semibold text-[color:var(--ob-ink)]">
              <Plus size={18} aria-hidden="true" /> {v.hotels.length ? "הוספת מלון נוסף" : "הוספת מלון"}
            </button>
          )}
        </section>
      )}

      {v.lodgingMode === "cities" && (
        <section className="ob-card space-y-2.5 p-3">
          {v.cities.map((c, i) => (
            <div key={i} className="flex items-center gap-2">
              <input aria-label={`עיר ${i + 1}`} value={c.city} placeholder="עיר" className="ob-input flex-1"
                onChange={(e) => setCity(i, { city: e.target.value })} />
              <div className="flex shrink-0 items-center rounded-xl border border-[color:var(--ob-line)] bg-[color:var(--ob-card)]">
                <button type="button" aria-label="פחות לילות" onClick={() => setCity(i, { nights: Math.max(1, c.nights - 1) })} className="h-11 w-10 text-lg">−</button>
                <span className="w-14 text-center text-sm font-semibold tabular-nums" aria-live="polite">{c.nights === 1 ? "לילה" : `${c.nights} לילות`}</span>
                <button type="button" aria-label="יותר לילות" onClick={() => setCity(i, { nights: c.nights + 1 })} className="h-11 w-10 text-lg">+</button>
              </div>
              <button type="button" aria-label={`הסרת ${c.city || "העיר"}`} onClick={() => set({ cities: v.cities.filter((_, j) => j !== i) })}
                className="flex h-11 w-9 shrink-0 items-center justify-center text-[color:var(--ob-muted)]">
                <Trash2 size={16} />
              </button>
            </div>
          ))}
          <div className="flex items-center justify-between gap-2 px-1">
            <button type="button" onClick={() => set({ cities: [...v.cities, { city: "", nights: Math.max(1, nights - used) }] })}
              className="flex h-11 items-center gap-1 text-sm font-semibold text-[color:var(--ob-coral-text)]">
              <Plus size={16} aria-hidden="true" /> עיר נוספת
            </button>
            <span className={`text-xs ${used > nights ? "text-[color:var(--destructive)]" : "text-[color:var(--ob-muted)]"}`}>{used} מתוך {nights} לילות</span>
          </div>
        </section>
      )}

      {v.lodgingMode && <DaysPreview v={v} />}
    </>
  );
}

/** "ימים 1–3: טוקיו": how the days will be labeled, grouped. */
function DaysPreview({ v }: { v: WizardValues }) {
  const map = cityByDateFor(v.lodgingMode, v.startDate, v.endDate, v.hotels, v.cities);
  const groups: { from: number; to: number; city: string }[] = [];
  Object.values(map).forEach((city, i) => {
    if (!city) return;
    const last = groups[groups.length - 1];
    if (last && last.city === city && last.to === i) last.to = i + 1;
    else groups.push({ from: i + 1, to: i + 1, city });
  });
  if (!groups.length) return null;
  return (
    <ul className="space-y-1 px-1 text-sm text-[color:var(--ob-muted)]">
      {groups.map((g) => (
        <li key={`${g.from}-${g.city}`}>
          {g.from === g.to ? `יום ${g.from}` : `ימים ${g.from}–${g.to}`}: <bdi className="font-semibold text-[color:var(--ob-ink)]">{g.city}</bdi>
        </li>
      ))}
    </ul>
  );
}

// ---------- screen 5: connect the AI ----------
function StepConnect() {
  return (
    <div className="space-y-3">
      {CONNECT_CARDS.map((c) => <ConnectCardView key={c.id} card={c} prominent={false} />)}
    </div>
  );
}

// ---------- screen 6: first itinerary ----------
function StepPlan({ tripId }: { tripId: string }) {
  const [pasteOpen, setPasteOpen] = useState(false);
  const { data: days = [] } = useDays();
  return (
    <>
      <InitialPlanCard onPaste={() => setPasteOpen(true)} />
      <ImportAISheet
        open={pasteOpen}
        onOpenChange={setPasteOpen}
        tripId={tripId}
        getPrompt={() => generatePlanningPrompt(tripId).then((r) => r.prompt)}
        promptKey="planning-brief"
        days={days.map((d) => ({ id: d.id, day_number: d.day_number, date: d.date, city_label: d.city_label }))}
      />
    </>
  );
}
