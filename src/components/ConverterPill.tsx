import { useEffect, useRef, useState } from "react";
import { ArrowLeftRight } from "lucide-react";
import { useSettings, useTrip } from "@/hooks/use-trip";
import { useBaseCurrency, useTargetCurrency } from "@/lib/currency";
import { getRates, convert, staleRateLabel } from "@/lib/fx";
import { supabase } from "@/integrations/supabase/client";
import { useQueryClient } from "@tanstack/react-query";
import { BottomSheet } from "./BottomSheet";
import {
  converterCurrencies, converterPillLabel, converterQuickPairs, currencyFractionDigits,
  currencySymbol, fallbackConverterPair, initialConverterPair,
} from "@/lib/converter-pair";

export function ConverterPill() {
  const [open, setOpen] = useState(false);
  const base = useBaseCurrency();
  const target = useTargetCurrency();
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="text-xs px-3 py-1.5 rounded-full bg-card border border-border text-muted-foreground min-h-0 h-auto"
        aria-label="ממיר מטבע"
      >
        {converterPillLabel(base, target)}
      </button>
      <BottomSheet open={open} onOpenChange={setOpen} title="ממיר מטבע" repositionInputs={false}>
        <Converter />
      </BottomSheet>
    </>
  );
}

function Converter() {
  const { data: settings } = useSettings();
  const qc = useQueryClient();
  const manual = Number(settings?.manual_exchange_rate ?? 0);
  const base = useBaseCurrency();
  const target = useTargetCurrency();
  const { data: trip } = useTrip();
  const [rates, setRates] = useState<Awaited<ReturnType<typeof getRates>>>(null);
  const [loading, setLoading] = useState(true);
  // Remounted on every opening (BottomSheet drops its content when closed), so a swap made
  // here lasts only for this opening.
  const opening = initialConverterPair(trip?.currency_code, base);
  const fallback = fallbackConverterPair(base);
  const [from, setFrom] = useState(opening?.from ?? fallback.from);
  const [to, setTo] = useState(opening?.to ?? fallback.to);
  const [amount, setAmount] = useState("100");
  const [useManual, setUseManual] = useState(false);
  // Trip/settings may arrive after the sheet opened: follow the opening pair until the user
  // changes the pair themselves.
  const pairTouched = useRef(false);
  useEffect(() => {
    if (pairTouched.current || !opening) return;
    setFrom(opening.from);
    setTo(opening.to);
  }, [opening?.from, opening?.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const amountRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // autoFocus focuses inside the opening tap (mobile keyboards need that); this fallback
    // covers the dialog's own focus handling, and selects the amount so typing replaces it.
    const t = setTimeout(() => {
      const el = amountRef.current;
      if (!el) return;
      if (document.activeElement !== el) el.focus({ preventScroll: true });
      try { el.select(); } catch { /* some engines refuse select() on number inputs */ }
    }, 50);
    return () => clearTimeout(t);
  }, []);
  const currencyOptions = converterCurrencies(base, target, from, to);

  useEffect(() => {
    getRates().then((r) => { setRates(r); setLoading(false); });
  }, []);

  const n = Number(amount) || 0;
  const manualRate = useManual && manual > 0 ? { base, target, rate: manual } : null;
  const result = convert(n, from, to, rates, manualRate);
  const manualApplies = !manualRate || (from === base && to === target) || (from === target && to === base);

  function setPair(f: string, t: string) { pairTouched.current = true; setFrom(f); setTo(t); }

  return (
    <div className="space-y-4 pt-2 pb-[env(safe-area-inset-bottom)]">
      <div className="grid grid-cols-[1fr_auto_1fr] gap-2 items-center">
        <select value={from} onChange={(e) => { pairTouched.current = true; setFrom(e.target.value); }}
          aria-label="ממטבע"
          className="rounded-lg bg-background border border-input px-3">
          {currencyOptions.map((c) => <option key={c}>{c}</option>)}
        </select>
        <button
          type="button"
          onClick={() => { pairTouched.current = true; const t = from; setFrom(to); setTo(t); }}
          className="h-11 w-11 rounded-full border border-border flex items-center justify-center min-h-0"
          aria-label="החלף"
        >
          <ArrowLeftRight size={16} />
        </button>
        <select value={to} onChange={(e) => { pairTouched.current = true; setTo(e.target.value); }}
          aria-label="למטבע"
          className="rounded-lg bg-background border border-input px-3">
          {currencyOptions.map((c) => <option key={c}>{c}</option>)}
        </select>
      </div>

      <input
        ref={amountRef}
        autoFocus
        type="number"
        inputMode="decimal"
        aria-label="סכום להמרה"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        className="w-full rounded-lg bg-background border border-input px-3 text-xl"
      />

      <div className="text-center py-6 border-y border-border">
        <div className="text-4xl font-medium tabular-nums">
          {result.toLocaleString(undefined, { maximumFractionDigits: currencyFractionDigits(to) })}
        </div>
        <div className="text-sm text-muted-foreground mt-1">{to}</div>
      </div>

      <div className="grid grid-cols-4 gap-2">
        {converterQuickPairs(base, target).map(([f, t]) => (
          <QuickBtn key={`${f}>${t}`} onClick={() => setPair(f, t)}>{currencySymbol(f)}→{currencySymbol(t)}</QuickBtn>
        ))}
      </div>

      <label className="flex items-center justify-between text-sm py-2">
        <span>שער מוגדר ידנית</span>
        <input type="checkbox" checked={useManual} onChange={(e) => setUseManual(e.target.checked)} className="min-h-0 h-4 w-8" />
      </label>

      {useManual && !manualApplies && (
        <p className="text-xs text-muted-foreground">השער הידני חל רק על {base} ⇄ {target}.</p>
      )}

      {useManual && (
        <div>
          <label className="text-xs text-muted-foreground">שער ידני — 1 {base} = X {target}</label>
          <input
            type="number"
            step="0.01"
            defaultValue={manual > 0 ? manual : ""}
            onBlur={async (e) => {
              const v = Number(e.target.value);
              if (!v) return;
              await supabase.from("settings").update({ manual_exchange_rate: v }).eq("id", settings!.id);
              qc.invalidateQueries({ queryKey: ["settings"] });
            }}
            className="w-full mt-1 rounded-lg bg-background border border-input px-3"
          />
        </div>
      )}

      <p className="text-xs text-muted-foreground text-center">
        {loading
          ? "טוען שערים..."
          : rates?.stale
            ? staleRateLabel(rates.date)
            : rates
              ? `שער שוק יומי · exchangerate-api.com · עודכן ${rates.date}`
              : "אין חיבור — נדרש שער ידני"}
      </p>
    </div>
  );
}

function QuickBtn({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button onClick={onClick} className="h-11 rounded-lg border border-border bg-background text-sm min-h-0">
      {children}
    </button>
  );
}
