/**
 * Opening direction: destination currency → home currency (type ¥, see ₪), from the active
 * trip's currency. Without a trip currency (or when it equals the home currency) the
 * previous default pair is kept. Never persisted: every opening starts here again.
 */
export function initialConverterPair(
  tripCurrency: string | null | undefined,
  base: string,
): { from: string; to: string } | null {
  const t = (tripCurrency ?? "").trim().toUpperCase();
  const b = (base || "").trim().toUpperCase();
  if (!t || !b || t === b) return null;
  return { from: t, to: b };
}

const norm = (c: string | null | undefined) => (c ?? "").trim().toUpperCase();

/** The foreign side the converter shows against the home currency when the trip has none (or is at home). */
function counterpart(base: string): string {
  return base === "USD" ? "EUR" : "USD";
}

/**
 * Opening pair when `initialConverterPair` has none (no trip currency, or a trip in the home
 * currency such as Israel): home currency → USD, never home → home.
 */
export function fallbackConverterPair(base: string): { from: string; to: string } {
  const b = norm(base) || "ILS";
  return { from: b, to: counterpart(b) };
}

/** Quick-pair buttons: home/trip currency both ways plus USD and EUR against the trip currency. No duplicates, never X→X. */
export function converterQuickPairs(base: string, target: string): Array<[string, string]> {
  const b = norm(base) || "ILS";
  const t = norm(target);
  const candidates: Array<[string, string]> =
    !t || t === b
      ? [[b, "USD"], ["USD", b], [b, "EUR"], ["EUR", b]]
      : [[b, t], [t, b], ["USD", t], ["EUR", t]];
  const seen = new Set<string>();
  return candidates.filter(([f, to]) => {
    const key = `${f}>${to}`;
    if (f === to || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Currencies offered in the pickers: home, trip, USD, EUR, then whatever is currently selected. */
export function converterCurrencies(base: string, target: string, ...selected: string[]): string[] {
  return Array.from(new Set([base, target, "USD", "EUR", ...selected].map(norm).filter(Boolean)));
}

/** Narrow symbol of a currency ("₪", "¥", "€", "$"); the code itself when the runtime has none. */
export function currencySymbol(code: string): string {
  const c = norm(code);
  try {
    const part = new Intl.NumberFormat("he-IL", { style: "currency", currency: c, currencyDisplay: "narrowSymbol" })
      .formatToParts(0)
      .find((p) => p.type === "currency");
    return part?.value || c;
  } catch {
    return c;
  }
}

/** Pill label: "₪ ⇄ ¥" for a trip in Japan, "₪ ⇄ €" for Italy, "₪ ⇄ $" at home or without a trip. */
export function converterPillLabel(base: string, target: string): string {
  const b = norm(base) || "ILS";
  const t = norm(target);
  const other = !t || t === b ? counterpart(b) : t;
  return `${currencySymbol(b)} ⇄ ${currencySymbol(other)}`;
}

/** Fraction digits the result should show (JPY 0, ILS 2, ...). */
export function currencyFractionDigits(code: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency: norm(code) }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}
