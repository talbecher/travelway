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
