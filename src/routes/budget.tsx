import { createFileRoute } from "@tanstack/react-router";
import { useLayoutEffect, useRef, useState } from "react";
import { Pencil, Plus, Settings, Trash2 } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useTrip, useExpenses, useSettings } from "@/hooks/use-trip";
import { hebDate } from "@/lib/format";
import {
  formatMoney,
  useBaseCurrency,
  useTargetCurrency,
  useConversion,
  conversionLabel,
  NO_RATE_MESSAGE,
} from "@/lib/currency";
import { CATEGORY_LABELS } from "@/lib/constants";
import { BottomSheet, BottomSheetFooter } from "@/components/BottomSheet";
import { DateField } from "@/components/DateField";
import { EmptyState } from "@/components/EmptyState";
import { toast } from "sonner";
import { assertOnline } from "@/hooks/use-online";
import { openQuickExpense } from "@/components/GlobalFab";
import { BudgetOverview } from "@/components/budget/BudgetOverview";

export const Route = createFileRoute("/budget")({
  head: () => ({ meta: [
    { title: "תקציב הטיול | Travel Way" },
    { name: "description", content: "הוצאות הטיול, יתרה ופירוט לפי קטגוריות ב־Travel Way." },
    { property: "og:title", content: "תקציב הטיול | Travel Way" },
    { property: "og:description", content: "מעקב אחר יתרת התקציב והוצאות הטיול לפי קטגוריות." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary" },
  ] }),
  component: Budget,
});

type Expense = {
  id: string;
  category: string;
  description: string | null;
  location_name: string | null;
  amount_ils: number;
  amount_foreign: number | null;
  foreign_currency: string | null;
  expense_date: string;
};

/**
 * Height that fills the viewport below `ref` and above the bottom nav, so the
 * page itself does not scroll and the list scrolls inside its card.
 */
function useFillHeight(ref: React.RefObject<HTMLElement | null>): number | null {
  const [h, setH] = useState<number | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const el = ref.current;
      if (!el) return;
      const top = el.getBoundingClientRect().top + window.scrollY;
      const main = el.closest("main");
      const pad = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
      setH(Math.max(420, Math.floor(window.innerHeight - top - pad)));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [ref]);
  return h;
}

function Budget() {
  const { data: trip } = useTrip();
  const { data: expenses = [], isLoading } = useExpenses();
  const base = useBaseCurrency();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [editExpense, setEditExpense] = useState<Expense | null>(null);
  const qc = useQueryClient();
  const pageRef = useRef<HTMLDivElement>(null);
  const fillHeight = useFillHeight(pageRef);

  const budget = Number(trip?.total_budget_ils ?? 0);

  const del = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("expenses").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["expenses"] }); toast.success("נמחק"); },
  });

  if (isLoading) return <div className="pt-6 animate-pulse space-y-3">
    <div className="h-52 rounded-2xl bg-card border border-border" />
    <div className="h-32 rounded-2xl bg-card border border-border" />
  </div>;

  return (
    <div
      ref={pageRef}
      className="budget-page pt-2 pb-2 flex flex-col gap-3 min-h-0"
      style={{ height: fillHeight ?? "calc(100dvh - 140px)" }}
    >
      <header className="flex items-center justify-between gap-2 shrink-0">
        <h1>תקציב</h1>
        <div className="flex items-center gap-2">
          <button onClick={() => setSettingsOpen(true)} aria-label="הגדרות תקציב" className="w-11 h-11 rounded-full border border-border flex items-center justify-center min-h-0">
            <Settings size={18} />
          </button>
          <button
            onClick={() => openQuickExpense()}
            aria-label="הוספת הוצאה"
            className="w-11 h-11 min-h-0 rounded-full bg-[color:var(--accent)] text-white flex items-center justify-center"
          >
            <Plus size={20} />
          </button>
        </div>
      </header>

      <BudgetOverview
        expenses={expenses as Expense[]}
        startDate={trip?.start_date}
        endDate={trip?.end_date}
        budget={budget}
        currency={base}
        renderExpense={(e) => (
          <ExpenseRow
            expense={e}
            currency={base}
            onEdit={() => setEditExpense(e)}
            onDelete={() => { if (confirm("למחוק הוצאה?")) del.mutate(e.id); }}
          />
        )}
        empty={
          <EmptyState
            variant="expenses"
            title="אין הוצאות עדיין"
            hint="הוסיפו את ההוצאה הראשונה של הטיול"
            cta={
              <button
                onClick={() => openQuickExpense()}
                className="h-11 min-h-0 rounded-full bg-[color:var(--accent)] px-5 text-sm font-medium text-white inline-flex items-center gap-1.5"
              >
                <Plus size={16} />
                הוספת הוצאה
              </button>
            }
          />
        }
      />

      <BottomSheet open={settingsOpen} onOpenChange={setSettingsOpen} title="הגדרות תקציב">
        <BudgetSettings onDone={() => setSettingsOpen(false)} />
      </BottomSheet>

      {/* Opens on top of the overview's detail sheet, which stays open behind it. */}
      <BottomSheet open={!!editExpense} onOpenChange={(o) => !o && setEditExpense(null)} title="ערוך הוצאה">
        {editExpense && <EditExpenseForm expense={editExpense} onDone={() => setEditExpense(null)} />}
      </BottomSheet>
    </div>
  );
}

/** One expense with its edit and delete actions (the page's original row markup). */
function ExpenseRow({ expense: e, currency, onEdit, onDelete }: {
  expense: Expense;
  currency: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const foreign = e.amount_foreign != null && !!e.foreign_currency;
  return (
    <div className="budget-expense p-3 flex items-center gap-3">
      <div className="budget-expense-description flex-1 min-w-0">
        <div className="text-sm truncate"><bdi>{e.description || CATEGORY_LABELS[e.category]}</bdi></div>
        <div className="text-xs text-muted-foreground">
          {hebDate(e.expense_date)}{e.location_name ? ` · ${e.location_name}` : ""}
        </div>
      </div>
      <div className="budget-expense-money tabular-nums text-sm">
        {foreign && <div className="budget-original"><bdi>{formatMoney(e.amount_foreign, e.foreign_currency)}</bdi></div>}
        <div className={foreign ? "budget-converted text-xs text-muted-foreground" : ""}><bdi>{formatMoney(e.amount_ils, currency)}</bdi></div>
      </div>
      <div className="budget-expense-actions flex gap-1">
        <button onClick={onEdit} aria-label="ערוך"
          className="w-11 h-11 rounded-full border border-border flex items-center justify-center min-h-0">
          <Pencil size={14} />
        </button>
        <button onClick={onDelete} aria-label="מחק"
          className="w-11 h-11 rounded-full border border-border flex items-center justify-center min-h-0 text-[color:var(--accent-2)]">
          <Trash2 size={14} />
        </button>
      </div>
    </div>
  );
}

function EditExpenseForm({ expense, onDone }: { expense: Expense; onDone: () => void }) {
  const qc = useQueryClient();
  const base = useBaseCurrency();
  const tripTarget = useTargetCurrency();
  // Open with the expense's own currency, not the trip default.
  const isForeign = expense.amount_foreign != null && !!expense.foreign_currency;
  const fxCurrency = (isForeign ? expense.foreign_currency! : tripTarget).toUpperCase();
  const conv = useConversion(fxCurrency);
  const initialAmount = String(isForeign ? expense.amount_foreign : expense.amount_ils);
  const initialCurrency: "ILS" | "FX" = isForeign ? "FX" : "ILS";
  const [amount, setAmount] = useState(initialAmount);
  const [currency, setCurrency] = useState<"ILS" | "FX">(initialCurrency);
  const [category, setCategory] = useState(expense.category);
  const [description, setDescription] = useState(expense.description ?? "");
  const [location, setLocation] = useState(expense.location_name ?? "");
  const [date, setDate] = useState(expense.expense_date);

  const moneyChanged = amount !== initialAmount || currency !== initialCurrency;

  const save = useMutation({
    mutationFn: async () => {
      const n = Number(amount);
      if (!n || n <= 0) throw new Error("סכום לא תקין");
      // Non-money edits must never recalculate the stored amounts.
      let amount_ils = Number(expense.amount_ils);
      let amount_foreign = expense.amount_foreign;
      let foreign_currency = expense.foreign_currency;
      if (moneyChanged) {
        if (currency === "ILS" || conv.sameCurrency) {
          amount_ils = n;
          amount_foreign = null;
          foreign_currency = null;
        } else {
          if (!conv.rate || conv.rate <= 0) throw new Error(NO_RATE_MESSAGE);
          amount_ils = n / conv.rate;
          amount_foreign = n;
          foreign_currency = fxCurrency;
        }
      }
      const { error } = await supabase.from("expenses").update({
        amount_ils, amount_foreign, foreign_currency,
        category: category as "food" | "attraction" | "transport" | "shopping" | "accommodation" | "other",
        description: description || null,
        location_name: location || null, expense_date: date,
      }).eq("id", expense.id);
      if (error) throw error;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["expenses"] }); toast.success("נשמר"); onDone(); },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <form id="edit-expense-form" onSubmit={(e) => { e.preventDefault(); if (!assertOnline()) return; save.mutate(); }} className="min-w-0 max-w-full space-y-3 pt-2 [&_input]:text-base [&_select]:text-base [&_textarea]:text-base">
      <div>
        <label className="text-xs text-muted-foreground">סכום</label>
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] gap-2 mt-1">
          <input type="number" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)}
            className="min-w-0 w-full rounded-lg bg-background border border-input px-3 h-11" />
          <div className="flex rounded-lg border border-input overflow-hidden">
            <button type="button" onClick={() => setCurrency("ILS")}
              className={`px-3 ${currency === "ILS" ? "bg-[color:var(--accent)] text-white" : "bg-background"}`}>{base}</button>
            {!conv.sameCurrency && (
              <button type="button" onClick={() => setCurrency("FX")}
                className={`px-3 ${currency === "FX" ? "bg-[color:var(--accent)] text-white" : "bg-background"}`}>{fxCurrency}</button>
            )}
          </div>
        </div>
        {currency === "FX" && !conv.sameCurrency && (
          <p className="mt-1 text-[11px] text-muted-foreground">
            {conv.rate ? `יומר לפי ${conversionLabel(conv)}` : NO_RATE_MESSAGE}
          </p>
        )}
      </div>
      <div>
        <label className="text-xs text-muted-foreground">קטגוריה</label>
        <select value={category} onChange={(e) => setCategory(e.target.value)}
          className="w-full mt-1 rounded-lg bg-background border border-input px-3 h-11">
          {Object.entries(CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div>
        <label className="text-xs text-muted-foreground">תיאור</label>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2}
          className="w-full mt-1 rounded-lg bg-background border border-input px-3 py-2" />
      </div>
      <div>
        <label className="text-xs text-muted-foreground">מיקום</label>
        <input value={location} onChange={(e) => setLocation(e.target.value)}
          className="w-full mt-1 rounded-lg bg-background border border-input px-3 h-11" />
      </div>
      <div>
        <label className="text-xs text-muted-foreground">תאריך</label>
        <div className="mt-1"><DateField value={date} onChange={setDate} /></div>
      </div>
      <BottomSheetFooter>
        <button type="submit" form="edit-expense-form" disabled={save.isPending}
          className="w-full h-12 rounded-lg bg-[color:var(--accent)] text-white font-medium disabled:opacity-50">
          {save.isPending ? "שומר..." : "שמור"}
        </button>
      </BottomSheetFooter>
    </form>
  );
}

const BASE_CURRENCIES = ["ILS", "USD", "EUR", "GBP", "JPY"] as const;

function BudgetSettings({ onDone }: { onDone: () => void }) {
  const { data: trip } = useTrip();
  const { data: settings } = useSettings();
  const { data: expenses = [] } = useExpenses();
  const qc = useQueryClient();
  const base = useBaseCurrency();
  const target = useTargetCurrency();
  const conv = useConversion();
  const [budget, setBudget] = useState(String(trip?.total_budget_ils ?? 0));
  const [rate, setRate] = useState(
    settings?.manual_exchange_rate ? String(settings.manual_exchange_rate) : "",
  );
  const [baseCurrency, setBaseCurrency] = useState(base);

  const baseLocked = expenses.length > 0 || Number(trip?.total_budget_ils ?? 0) > 0;
  const baseChanged = baseCurrency !== base;

  async function save() {
    if (trip) await supabase.from("trips").update({ total_budget_ils: Number(budget) }).eq("id", trip.id);
    if (settings) {
      const manual = Number(rate);
      await supabase.from("settings").update({
        base_currency: baseLocked ? base : baseCurrency,
        // Changing the currency pair invalidates any manual rate.
        manual_exchange_rate: baseChanged && !baseLocked ? null : manual > 0 ? manual : null,
      }).eq("id", settings.id);
    }
    qc.invalidateQueries({ queryKey: ["trip"] });
    qc.invalidateQueries({ queryKey: ["settings"] });
    toast.success("נשמר");
    onDone();
  }

  return (
    <div className="space-y-3 pt-2">
      <div>
        <label className="text-xs text-muted-foreground">מטבע התקציב</label>
        <select
          value={baseCurrency}
          disabled={baseLocked}
          onChange={(e) => setBaseCurrency(e.target.value)}
          className="w-full mt-1 rounded-lg bg-background border border-input px-3 h-11 disabled:opacity-60"
        >
          {Array.from(new Set([base, ...BASE_CURRENCIES])).map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        {baseLocked && (
          <p className="mt-1 text-[11px] text-muted-foreground">לא ניתן לשנות — כבר קיימים תקציב או הוצאות</p>
        )}
      </div>
      <div>
        <label className="text-xs text-muted-foreground">תקציב כולל ({base})</label>
        <input type="number" value={budget} onChange={(e) => setBudget(e.target.value)}
          className="w-full mt-1 rounded-lg bg-background border border-input px-3 h-11" />
      </div>
      {base !== target && (
        <div>
          <label className="text-xs text-muted-foreground">שער ידני — 1 {base} = X {target}</label>
          <input type="number" step="0.01" value={rate} placeholder="ריק = שער שוק יומי"
            onChange={(e) => setRate(e.target.value)}
            className="w-full mt-1 rounded-lg bg-background border border-input px-3 h-11" />
          <p className="mt-1 text-[11px] text-muted-foreground">
            {conv.rate || conv.stale ? conversionLabel(conv) : NO_RATE_MESSAGE}
          </p>
        </div>
      )}
      <button onClick={save} className="w-full h-12 rounded-lg bg-[color:var(--accent)] text-white font-medium">שמור</button>
    </div>
  );
}
