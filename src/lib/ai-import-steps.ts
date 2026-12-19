// Pure texts and grouping for the three-step AI import sheet (copy request → send in chat → paste).

export type ImportSheetMode = "full" | "day" | "recs";

export const AI_CHAT_TARGETS = [
  { label: "Claude", url: "https://claude.ai/new" },
  { label: "ChatGPT", url: "https://chatgpt.com" },
  { label: "Gemini", url: "https://gemini.google.com" },
] as const;

export const IMPORT_STEPS = {
  copy: "1. העתיקו בקשה",
  copyHint: "בחרו צ׳אט: הבקשה תועתק והצ׳אט ייפתח בחלון חדש.",
  copyOnly: "📋 רק להעתיק",
  send: "2. שלחו אותה בצ'אט",
  sendHint: "הדביקו את הבקשה בצ׳אט ושלחו. חכו עד שהתשובה תסתיים.",
  paste: "3. הדביקו כאן את כל התשובה, לא צריך לנקות אותה",
  placeholder: "הדביקו את כל התשובה מהצ'אט",
  preparing: "מכין בקשה…",
  copied: "✅ הבקשה הועתקה",
  copyFailed: "ההעתקה נכשלה. נסו שוב, או לחצו על \"רק להעתיק\".",
  promptFailed: "לא הצלחנו להכין את הבקשה. נסו שוב בעוד רגע.",
  check: "בדוק ותצוגה מקדימה",
} as const;

export const IMPORT_SHEET_HEADER: Record<ImportSheetMode, { title: string; subtitle: string }> = {
  full: {
    title: "📥 תכנון המסלול עם AI",
    subtitle: "שלושה צעדים קצרים. שום דבר לא נשמר לפני שתבדקו ותאשרו.",
  },
  day: {
    title: "📥 תכנון היום עם AI",
    subtitle: "שלושה צעדים קצרים. שום דבר לא נשמר לפני שתבדקו ותאשרו.",
  },
  recs: {
    title: "💡 המלצות בעזרת AI",
    subtitle: "המקומות יישמרו בהמלצות. תוכלו להוסיף אותם למסלול בהמשך.",
  },
};

type DayLite = { day_number: number; date?: string | null; city_label?: string | null };
type EntryLite = { day_number: number };

export type DayGroup<E> = {
  day_number: number;
  /** "יום 2 · טוקיו · 02.05" (city and date only when known). */
  label: string;
  items: Array<{ entry: E; index: number }>;
};

/**
 * Groups preview entries by day, in day order, keeping each entry's original index (selection
 * state is indexed by it) and the order the AI gave inside each day.
 */
export function groupEntriesByDay<E extends EntryLite>(
  entries: E[],
  days: DayLite[],
  formatDate: (iso: string) => string,
): DayGroup<E>[] {
  const byNumber = new Map(days.map((d) => [d.day_number, d]));
  const groups = new Map<number, DayGroup<E>>();
  entries.forEach((entry, index) => {
    let g = groups.get(entry.day_number);
    if (!g) {
      const d = byNumber.get(entry.day_number);
      const parts = [`יום ${entry.day_number}`];
      if (d?.city_label?.trim()) parts.push(d.city_label.trim());
      if (d?.date) parts.push(formatDate(d.date));
      g = { day_number: entry.day_number, label: parts.join(" · "), items: [] };
      groups.set(entry.day_number, g);
    }
    g.items.push({ entry, index });
  });
  return [...groups.values()].sort((a, b) => a.day_number - b.day_number);
}

/** "3 תחנות" / "תחנה אחת". */
export const stopsCountHe = (n: number) => (n === 1 ? "תחנה אחת" : `${n} תחנות`);
