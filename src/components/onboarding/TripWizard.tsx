import { useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { toast } from "sonner";
import { ArrowLeft, ArrowRight, CalendarDays, Coins, Compass, Pencil, Plane, Tag, Users, Wallet } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { assertOnline } from "@/hooks/use-online";
import { setActiveTripId } from "@/lib/constants";
import { CURRENCIES, searchCountries, type Country } from "@/lib/countries";
import { autoTitle, createTrip, tripDayCount } from "@/lib/trip-create";
import {
  NOTES_MAX, WIZARD_DEFAULTS, WIZARD_STEPS, clearWizardDraft, countryByCode, firstInvalidStep, loadWizardDraft,
  saveWizardDraft, stepError, toCreateInput, wizardDraftToRestore, type WizardValues,
} from "@/lib/trip-wizard";
import { DateField } from "@/components/DateField";
import { LegalLinks } from "@/components/LegalLinks";
import { FeedbackLink } from "@/components/FeedbackLink";
import { CreatingOverlay, FOOD_OPTIONS, Field, INTEREST_OPTIONS, OB_CSS, PACE_OPTIONS, Tile, flagEmoji } from "./ob-ui";

/** The trip is created when "הבא" is pressed on this screen. */
const CREATE_AT_STEP = 3;

const TITLES: Record<number, { title: string; sub: string }> = {
  1: { title: "לאן נוסעים?", sub: "יעד ותאריכים, וממשיכים" },
  2: { title: "מי נוסע?", sub: "כמה אתם, תקציב ושם לטיול" },
  3: { title: "איך אתם אוהבים לטייל?", sub: "עוזר ל-AI להתאים לכם את המסלול. אפשר לדלג" },
};

/**
 * Creating a trip, one screen at a time. RTL: "הבא" brings the next screen in from the left.
 * Every change is kept in a session draft, so a reload returns to the same screen.
 */
export function TripWizard() {
  const navigate = useNavigate();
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
      const step = Math.min(values.step, CREATE_AT_STEP);
      setV({ ...values, step: firstInvalidStep(values, step) ?? step });
    }
    setReady(true);
  }, [user, ready]);

  useEffect(() => {
    if (ready && user) saveWizardDraft({ ...v, userId: user.id, savedAt: Date.now() });
  }, [v, ready, user]);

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
    mutationFn: (values: WizardValues) => createTrip(supabase, toCreateInput(values)),
    onSuccess: ({ tripId }) => {
      clearWizardDraft();
      setActiveTripId(tripId);
      toast.success("הטיול נוצר");
      window.location.href = "/";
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
    if (values.step === CREATE_AT_STEP) {
      if (create.isPending || create.isSuccess || !assertOnline()) return;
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

  const offset = reduceMotion ? 0 : 48;
  const variants = {
    enter: (d: number) => ({ x: d > 0 ? -offset : offset, opacity: 0 }),
    center: { x: 0, opacity: 1 },
    exit: (d: number) => ({ x: d > 0 ? offset : -offset, opacity: 0 }),
  };
  const head = TITLES[v.step] ?? TITLES[1];
  const busy = create.isPending || create.isSuccess;

  return (
    <div className="ob-root -mx-4 min-w-0 space-y-4 px-4 pb-[calc(24px+env(safe-area-inset-bottom))] pt-5">
      <style>{OB_CSS}</style>

      <div className="space-y-2">
        <div className="flex items-center justify-between text-xs font-medium text-[color:var(--ob-muted)]">
          <span>שלב {v.step} מתוך {WIZARD_STEPS}</span>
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
          </motion.div>
        </AnimatePresence>
      </div>

      {error && <p role="alert" className="text-sm font-medium text-[color:var(--destructive)]">{error}</p>}

      <div className="space-y-2 pt-2">
        <button type="button" onClick={() => next()} disabled={busy}
          className="ob-cta flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-base font-semibold disabled:opacity-50">
          {v.step === CREATE_AT_STEP ? (busy ? "יוצר..." : "צור את הטיול") : "הבא"}
          {!busy && <ArrowLeft size={18} aria-hidden="true" />}
        </button>
        <div className="grid grid-cols-2 gap-2">
          {v.step > 1 ? (
            <button type="button" onClick={() => go(v.step - 1)} disabled={busy}
              className="flex h-11 items-center justify-center gap-1 rounded-xl border border-[color:var(--ob-line)] text-sm font-medium text-[color:var(--ob-ink)]">
              <ArrowRight size={16} aria-hidden="true" /> הקודם
            </button>
          ) : (
            <button type="button" onClick={() => navigate({ to: "/" })}
              className="h-11 text-sm font-medium text-[color:var(--ob-muted)]">
              ביטול
            </button>
          )}
          {v.step === 3 ? (
            <button type="button" disabled={busy}
              onClick={skipStyle}
              className="h-11 text-sm font-medium text-[color:var(--ob-muted)]">
              דלגו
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
