import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { Download, Plus, Settings } from "lucide-react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useTrip, useExpenses, useSettings } from "@/hooks/use-trip";
import { shortDayLabel } from "@/lib/budget-daily";
import {
  formatMoney,
  useBaseCurrency,
  useTargetCurrency,
  useConversion,
  conversionLabel,
  NO_RATE_MESSAGE,
} from "@/lib/currency";
import { CATEGORY_LABELS } from "@/lib/constants";
import { BottomSheet, BottomSheetFooter, useFormDirty } from "@/components/BottomSheet";
import { deleteConfirmOpts, showUndoToast, useConfirm, useEmptiedGuard } from "@/components/DataGuard";
import { diffPatch, emptiedFields } from "@/lib/edit-guard";
import { deleteWithUndo, updateWithUndo } from "@/lib/undo-write";
import { DateField } from "@/components/DateField";
import { EmptyState } from "@/components/EmptyState";
import { toast } from "sonner";
import { assertOnline } from "@/hooks/use-online";
import { openQuickExpense } from "@/components/GlobalFab";
import { BudgetOverview } from "@/components/budget/BudgetOverview";
import { ExpenseExportSheet } from "@/components/budget/ExpenseExportSheet";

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

/** One screen between the app bar (52px + border) and the bottom nav (main's 74px padding). */
const PAGE_HEIGHT = "h-[calc(100dvh-53px-74px-env(safe-area-inset-top)-env(safe-area-inset-bottom))]";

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

function Budget() {
  const { data: trip } = useTrip();
  const { data: loadedExpenses, isLoading } = useExpenses();
  const expenses = loadedExpenses ?? [];
  const base = useBaseCurrency();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [editExpense, setEditExpense] = useState<Expense | null>(null);
  const qc = useQueryClient();

  const budget = Number(trip?.total_budget_ils ?? 0);

  const refreshExpenses = () => qc.invalidateQueries({ queryKey: ["expenses"] });
  // A deleted expense comes back with "בטל" (same id, every column, its links).
  const del = useMutation({
    mutationFn: (id: string) => deleteWithUndo("expenses", id),
    onSuccess: ({ undo }) => { refreshExpenses(); showUndoToast("נמחק", undo, { onUndone: refreshExpenses, undoneMessage: "שוחזר" }); },
    onError: (e: Error) => toast.error(e.message),
  });
  const { confirm: askConfirm, dialog: confirmDialog } = useConfirm();

  if (isLoading) return <div className={`${PAGE_HEIGHT} pt-6 animate-pulse space-y-3 overflow-hidden`}>
    <div className="h-52 rounded-2xl bg-card border border-border" />
    <div className="h-32 rounded-2xl bg-card border border-border" />
  </div>;

  return (
    <div className={`budget-page ${PAGE_HEIGHT} pt-1 pb-2 flex flex-col gap-2 overflow-hidden`}>
      <header className="flex items-center justify-between gap-2 shrink-0">
        <h1>תקציב</h1>
        <div className="flex items-center gap-2">
          {/* Export is read-only: it builds a file from the expenses already loaded. */}
          <button onClick={() => setExportOpen(true)} aria-label="ייצוא הוצאות לקובץ" className="w-11 h-11 rounded-full border border-border flex items-center justify-center min-h-0">
            <Download size={18} />
          </button>
          {/* Budget settings are only reachable from this page (the app bar has none). */}
          <button onClick={() => setSettingsOpen(true)} aria-label="הגדרות תקציב" className="w-11 h-11 rounded-full border border-border flex items-center justify-center min-h-0">
            <Settings size={18} />
          </button>
          <button
            onClick={() => openQuickExpense()}
            className="h-11 min-h-0 rounded-full bg-[color:var(--accent)] ps-3 pe-4 text-sm font-medium text-white inline-flex items-center gap-1"
          >
            <Plus size={16} aria-hidden />
            הוצאה
          </button>
        </div>
      </header>

      <BudgetOverview
        expenses={expenses as Expense[]}
        startDate={trip?.start_date}
        endDate={trip?.end_date}
        country={trip?.destination_country}
        budget={budget}
        currency={base}
        renderExpense={(e) => (
          <ExpenseRow expense={e} currency={base} onEdit={() => setEditExpense(e)} />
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

      {confirmDialog}
      {/* handleOnly: scrolling the preview table sideways or down must not close the sheet. */}
      <BottomSheet open={exportOpen} onOpenChange={setExportOpen} title="ייצוא הוצאות" handleOnly>
        <ExpenseExportSheet
          expenses={loadedExpenses}
          trip={trip}
          baseCurrency={base}
          onDone={() => setExportOpen(false)}
        />
      </BottomSheet>

      <BottomSheet open={settingsOpen} onOpenChange={setSettingsOpen} title="הגדרות תקציב">
        <BudgetSettings onDone={() => setSettingsOpen(false)} />
      </BottomSheet>

      {/* Opens on top of the overview's detail sheet, which stays open behind it. */}
      <BottomSheet open={!!editExpense} onOpenChange={(o) => !o && setEditExpense(null)} title="ערוך הוצאה">
        {editExpense && (
          <EditExpenseForm
            expense={editExpense}
            onDone={() => setEditExpense(null)}
            deleting={del.isPending}
            onDelete={async () => {
              const target = editExpense;
              if (!(await askConfirm(deleteConfirmOpts("למחוק הוצאה?", "אפשר לבטל מיד אחרי המחיקה.")))) return;
              if (!assertOnline()) return;
              del.mutate(target.id, { onSuccess: () => setEditExpense(null) });
            }}
          />
        )}
      </BottomSheet>
    </div>
  );
}

/** Compact expense row (≤60px). Tapping it opens the existing edit sheet, which also holds delete. */
function ExpenseRow({ expense: e, currency, onEdit }: { expense: Expense; currency: string; onEdit: () => void }) {
  const foreign = e.amount_foreign != null && !!e.foreign_currency;
  const meta = [shortDayLabel(e.expense_date), CATEGORY_LABELS[e.category] ?? e.category];
  return (
    <button
      type="button"
      onClick={onEdit}
      aria-label={`עריכת הוצאה: ${e.description || CATEGORY_LABELS[e.category] || ""}, ${formatMoney(e.amount_ils, currency)}`}
      className="w-full min-h-[52px] max-h-[60px] px-3 py-1.5 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 text-right"
    >
      <span className="min-w-0">
        <span className="block text-sm truncate"><bdi>{e.description || CATEGORY_LABELS[e.category]}</bdi></span>
        <span className="block text-xs text-muted-foreground truncate">
          {meta.join(" · ")}
          {foreign && <> · <bdi>{formatMoney(e.amount_foreign, e.foreign_currency)}</bdi></>}
        </span>
      </span>
      <span className="text-sm font-semibold tabular-nums"><bdi>{formatMoney(e.amount_ils, currency)}</bdi></span>
    </button>
  );
}

function EditExpenseForm({ expense, onDone, onDelete, deleting = false }: {
  expense: Expense;
  onDone: () => void;
  /** Delete button in the footer; uses the page's existing delete mutation. */
  onDelete?: () => void;
  deleting?: boolean;
}) {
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
      // Only changed fields are written; "בטל" restores exactly their previous values.
      return updateWithUndo("expenses", expense.id, expense, {
        amount_ils, amount_foreign, foreign_currency,
        category: category as "food" | "attraction" | "transport" | "shopping" | "accommodation" | "other",
        description: description || null,
        location_name: location || null, expense_date: date,
      });
    },
    onSuccess: (res) => {
      const refresh = () => qc.invalidateQueries({ queryKey: ["expenses"] });
      refresh();
      if (res.changed) showUndoToast("נשמר", res.undo, { onUndone: refresh });
      else toast.success("נשמר");
      onDone();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const emptied = useEmptiedGuard();
  useFormDirty({ amount, currency, category, description, location, date });

  return (
    <form id="edit-expense-form" onSubmit={async (e) => {
      e.preventDefault();
      if (!assertOnline()) return;
      // Clearing the description or the place asks first.
      const next = { description: description || null, location_name: location || null };
      if (!(await emptied.check(emptiedFields(expense, diffPatch(expense, next).patch)))) return;
      save.mutate();
    }} className="min-w-0 max-w-full space-y-3 pt-2 [&_input]:text-base [&_select]:text-base [&_textarea]:text-base">
      {emptied.dialog}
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
        <div className="flex gap-2">
          {onDelete && (
            <button type="button" onClick={onDelete} disabled={deleting || save.isPending}
              className="h-12 shrink-0 rounded-lg border border-border px-4 font-medium text-[color:var(--accent-2)] disabled:opacity-50">
              {deleting ? "מוחק..." : "מחק"}
            </button>
          )}
          <button type="submit" form="edit-expense-form" disabled={save.isPending || deleting}
            className="flex-1 h-12 rounded-lg bg-[color:var(--accent)] text-white font-medium disabled:opacity-50">
            {save.isPending ? "שומר..." : "שמור"}
          </button>
        </div>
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
