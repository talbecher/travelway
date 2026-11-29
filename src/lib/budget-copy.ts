/**
 * Plain-language texts for the budget page. Pure: amounts are formatted by the
 * caller's `money` function after rounding to whole units (no agorot).
 */
import type { CategoryStat, DayTone, Outlook, Pace } from "./budget-daily";

export type CopyStatus = "good" | "warn" | "over" | "neutral";

export type BudgetCopy = {
  status: CopyStatus;
  title: string | null;
  lines: string[];
  /** Today's ring; null when there is no "today" to show (before/after the trip). */
  ring: null | {
    caption: string;
    amount: string;
    /** 0..1 arc fill. */
    progress: number;
    /** Today went over — the centre turns red. */
    over: boolean;
    ariaLabel: string;
  };
};

type Money = (n: number) => string;

export const STATUS_TITLE: Record<"good" | "warn" | "over", string> = {
  good: "אתם בתקציב",
  warn: "קצת מעל",
  over: "מעל התקציב",
};

/** Legend names for the calendar tones (same thresholds as dayTone). */
export const TONE_NAME: Record<DayTone, string> = {
  good: "יום רגיל",
  warn: "יום יקר",
  over: "יום יקר מאוד",
  future: "עוד לא",
  neutral: "",
};

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export function budgetCopy(o: Outlook & { pace: Pace }, budget: number, money: Money): BudgetCopy {
  const r = (n: number) => money(Math.round(n));
  const pace = o.pace;

  if (pace.phase === "unknown") {
    return { status: "neutral", title: null, lines: ["כדי לראות תחזית צריך להגדיר תאריכי טיול."], ring: null };
  }

  if (!(budget > 0)) {
    const lines = [
      pace.average != null
        ? `הוצאתם עד עכשיו ${r(pace.totalSpent)}, בממוצע ${r(pace.average)} ליום.`
        : `הוצאתם עד עכשיו ${r(pace.totalSpent)}.`,
    ];
    const ring = pace.phase === "during" && pace.average != null
      ? {
          caption: "היום",
          amount: r(o.todaySpent),
          progress: pace.average > 0 ? clamp01(o.todaySpent / pace.average) : 0,
          over: false,
          ariaLabel: `היום הוצאתם ${r(o.todaySpent)}, הממוצע ${r(pace.average)} ליום`,
        }
      : null;
    return { status: "neutral", title: null, lines, ring };
  }

  const left = budget - pace.totalSpent;

  if (pace.phase === "before") {
    const days = o.tripDays;
    const lines = left >= 0
      ? [`יש לכם ${r(left)} ל-${days} ימי הטיול, בערך ${r(days > 0 ? left / days : 0)} ליום.`]
      : [`ההוצאות שכבר שולמו עוברות את התקציב ב-${r(-left)}.`];
    return { status: left >= 0 ? "neutral" : "over", title: "הטיול עוד לא התחיל", lines, ring: null };
  }

  const status: CopyStatus = o.status ?? "neutral";
  const title = o.status ? STATUS_TITLE[o.status] : null;

  if (pace.phase === "after") {
    const lines = [`הטיול נגמר. הוצאתם ${r(pace.totalSpent)} מתוך ${r(budget)}.`];
    lines.push(left >= 0 ? `נשארו לכם ${r(left)}.` : `חרגתם ב-${r(-left)}.`);
    return { status, title, lines, ring: null };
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
    lines.push(Math.round(-gap) > 0 ? `אם תמשיכו ככה, תסיימו עם ${r(-gap)} עודף.` : "אם תמשיכו ככה, תסיימו בדיוק בתקציב.");
  } else if (o.status === "warn") {
    lines.push(reqUsable ? `כדי לעמוד ביעד, נסו להוציא עד ${r(req!)} ליום.` : "התקציב נוצל, כל הוצאה נוספת היא חריגה.");
  } else if (o.status === "over") {
    lines.push(reqUsable ? `בקצב הזה תחרגו בכ-${r(gap)}. כדאי להוריד ל-${r(req!)} ליום.` : `בקצב הזה תחרגו בכ-${r(gap)}. התקציב כבר נוצל.`);
  }

  const ring = o.allowedPerDay != null
    ? {
        caption: todayOver ? "חרגתם" : "אפשר עוד",
        amount: r(Math.abs(remaining)),
        progress: allowed > 0 ? clamp01(o.todaySpent / allowed) : o.todaySpent > 0 ? 1 : 0,
        over: todayOver,
        ariaLabel: todayOver
          ? `היום חרגתם ב-${r(-remaining)}`
          : `היום הוצאתם ${r(o.todaySpent)}, אפשר עוד ${r(remaining)}`,
      }
    : null;
  return { status, title, lines, ring };
}

/** Sentence for the selected calendar day. */
export function daySentence(args: { total: number; target: number | null; isFuture: boolean; hasLodging: boolean }, money: Money): string {
  const r = (n: number) => money(Math.round(n));
  if (args.isFuture) return args.hasLodging ? "עוד לא · לינה שולמה" : "עוד לא";
  if (args.target == null) return `הוצאתם ${r(args.total)}`;
  const diff = Math.round(args.total) - Math.round(Math.max(0, args.target));
  if (diff === 0) return `הוצאתם ${r(args.total)}, בדיוק היעד היומי`;
  return diff < 0
    ? `הוצאתם ${r(args.total)}, ${r(-diff)} פחות מהיעד היומי`
    : `הוצאתם ${r(args.total)}, ${r(diff)} יותר מהיעד היומי`;
}

/** "X ו-Y הם רוב ההוצאות." from totals sorted largest first. */
export function topCategoriesSentence(cats: CategoryStat[], label: (c: string) => string): string | null {
  const total = cats.reduce((s, c) => s + c.total, 0);
  if (!(total > 0) || cats.length === 0) return null;
  const [a, b] = cats;
  if (a.total / total >= 0.5 || !b) return `רוב ההוצאות הלכו על ${label(a.category)}.`;
  if ((a.total + b.total) / total >= 0.5) return `${label(a.category)} ו${label(b.category)} הם רוב ההוצאות.`;
  return "ההוצאות מתחלקות בין כמה קטגוריות.";
}
