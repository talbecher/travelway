/**
 * Plain-language texts for the budget page. Pure: amounts are formatted by the
 * caller's `money` function after rounding to whole units (no agorot).
 */
import type { Outlook, Pace } from "./budget-daily";

export type CopyStatus = "good" | "warn" | "over" | "neutral";

export type BudgetCopy = {
  status: CopyStatus;
  title: string | null;
  lines: string[];
  /**
   * The one sentence under the top card's amount: during the trip the
   * projection against the target; before/after the trip (or without dates)
   * the state sentence; null without a budget.
   */
  forecast: string | null;
};

type Money = (n: number) => string;

export const STATUS_TITLE: Record<"good" | "warn" | "over", string> = {
  good: "אתם בתקציב",
  warn: "קצת מעל",
  over: "מעל התקציב",
};

export function budgetCopy(o: Outlook & { pace: Pace }, budget: number, money: Money): BudgetCopy {
  const r = (n: number) => money(Math.round(n));
  const pace = o.pace;

  if (pace.phase === "unknown") {
    const lines = ["כדי לראות תחזית צריך להגדיר תאריכי טיול."];
    return { status: "neutral", title: null, lines, forecast: lines[0] };
  }

  if (!(budget > 0)) {
    const lines = [
      pace.average != null
        ? `הוצאתם עד עכשיו ${r(pace.totalSpent)}, בממוצע ${r(pace.average)} ליום.`
        : `הוצאתם עד עכשיו ${r(pace.totalSpent)}.`,
    ];
    return { status: "neutral", title: null, lines, forecast: null };
  }

  const left = budget - pace.totalSpent;

  if (pace.phase === "before") {
    const days = o.tripDays;
    const lines = left >= 0
      ? [`יש לכם ${r(left)} ל-${days} ימי הטיול, בערך ${r(days > 0 ? left / days : 0)} ליום.`]
      : [`ההוצאות שכבר שולמו עוברות את התקציב ב-${r(-left)}.`];
    return { status: left >= 0 ? "neutral" : "over", title: "הטיול עוד לא התחיל", lines, forecast: lines[0] };
  }

  const status: CopyStatus = o.status ?? "neutral";
  const title = o.status ? STATUS_TITLE[o.status] : null;

  if (pace.phase === "after") {
    const lines = [`הטיול נגמר. הוצאתם ${r(pace.totalSpent)} מתוך ${r(budget)}.`];
    lines.push(left >= 0 ? `נשארו לכם ${r(left)}.` : `חרגתם ב-${r(-left)}.`);
    return { status, title, lines, forecast: lines.join(" ") };
  }

  // During the trip.
  const lines: string[] = [];
  const n = pace.daysLeft;
  // Shown allowance never goes below zero ("מתוך ₪0", not a negative amount).
  const allowed = Math.max(0, o.allowedPerDay ?? 0);
  if (left < 0) lines.push(`עברתם את התקציב ב-${r(-left)}.`);
  else if (n <= 1) lines.push(`נשארו לכם ${r(left)} להיום, היום האחרון של הטיול.`);
  else lines.push(`נשארו לכם ${r(left)} ל-${n} הימים הבאים (כולל היום).`);

  const remaining = allowed - o.todaySpent;
  const todayOver = remaining < 0;
  lines.push(
    todayOver
      ? `היום: הוצאתם ${r(o.todaySpent)} מתוך ${r(allowed)}, חרגתם ב-${r(-remaining)}.`
      : `היום: הוצאתם ${r(o.todaySpent)} מתוך ${r(allowed)}, אפשר עוד ${r(remaining)}.`,
  );

  const gap = o.gap ?? 0;
  const req = o.requiredPerDay;
  const reqUsable = req != null && Math.round(req) > 0;
  if (o.status === "good") {
    lines.push(Math.round(-gap) > 0 ? `בקצב הזה תסיימו עם ${r(-gap)} עודף.` : "בקצב הזה תסיימו בדיוק בתקציב.");
  } else if (o.status === "warn") {
    lines.push(reqUsable ? `כדי לעמוד ביעד, נסו להוציא עד ${r(req!)} ליום.` : "התקציב נוצל, כל הוצאה נוספת היא חריגה.");
  } else if (o.status === "over") {
    lines.push(reqUsable ? `בקצב הזה תחרגו בכ-${r(gap)}. כדאי להוריד ל-${r(req!)} ליום.` : `בקצב הזה תחרגו בכ-${r(gap)}. התקציב כבר נוצל.`);
  }

  // The projection sentence (third line) is the card's forecast.
  return { status, title, lines, forecast: o.status ? lines[lines.length - 1] : null };
}
