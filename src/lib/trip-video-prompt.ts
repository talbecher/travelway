/**
 * "הפכו את הטיול לסרטון": a ready Hebrew prompt for an AI chat, built from the summary page's
 * TripSummary. Pure and read-only: no fetches, no writes, no people's names and no ids (only the
 * trip title, destination, cities and place names). Each rule is unit-tested in
 * trip-video-prompt.test.ts.
 *
 * - Format: vertical 9:16, the chosen length, the chosen style's motion / transition / pace / music
 *   keywords, short Hebrew captions and big numbers.
 * - Trip: title, destination, dates, days, cities in order with their days, km and places.
 * - Highlights: up to 5 of "הכי טובים" with rating and a quote of at most QUOTE_MAX characters, and
 *   2–3 top places per city.
 * - Money only when `includeMoney`: total, average per day, and the amount left over if any.
 * - Scenes: opening, one chapter per city (time by its days), best, numbers, closing; each with a
 *   start–end second, adding up to the chosen length.
 * - Tool lines: ChatGPT / Gemini make a video or a scene script; Claude makes one 1080×1920 HTML.
 * - Length: at most PROMPT_MAX characters; details are dropped step by step to fit.
 */
import { dayCountLabel, kmNumber, type TripSummary } from "./trip-summary";

export type VideoTool = "chatgpt" | "claude" | "gemini";
export type VideoLength = 30 | 60;
export type VideoStyle = "energetic" | "cinematic" | "nostalgic";

export type VideoPromptOptions = {
  tool: VideoTool;
  seconds: VideoLength;
  style: VideoStyle;
  includeMoney: boolean;
  /** Formats an amount in the base currency (default "₪1,234"). */
  money?: (n: number) => string;
};

export const VIDEO_TOOLS: ReadonlyArray<{ id: VideoTool; label: string; url: string }> = [
  { id: "chatgpt", label: "ChatGPT", url: "https://chatgpt.com" },
  { id: "claude", label: "Claude", url: "https://claude.ai/new" },
  { id: "gemini", label: "Gemini", url: "https://gemini.google.com" },
];

export const VIDEO_STYLES: ReadonlyArray<{ id: VideoStyle; label: string; keywords: string }> = [
  {
    id: "energetic",
    label: "אנרגטי",
    keywords:
      "קאטים מהירים על הביט, zoom-in ו-whip pan, מעברי swipe ו-glitch קצרים, 0.5–1 שנ׳ לתמונה, מוזיקה פופ/אלקטרונית אופטימית בכ-125 BPM",
  },
  {
    id: "cinematic",
    label: "קולנועי ורגוע",
    keywords:
      "תנועת מצלמה איטית (Ken Burns, dolly ו-pan עדינים), מעברי crossfade ו-dip to black, 2–3 שנ׳ לתמונה, צבעים חמים-קולנועיים, מוזיקה פסנתר/תזמורתית אמביינט בכ-80 BPM",
  },
  {
    id: "nostalgic",
    label: "נוסטלגי",
    keywords:
      "גרעין פילם, vignette, צבעים דהויים וחמים, light leaks, מעברי dissolve רכים, 1.5–2.5 שנ׳ לתמונה, מוזיקה אקוסטית/לו-פיי בכ-90 BPM",
  },
];

/** Longest review quote, in characters (the "…" included). */
export const QUOTE_MAX = 80;
/** Target maximum prompt length, in characters. */
export const PROMPT_MAX = 2500;

const TOOL_LINES: Record<VideoTool, string> = {
  chatgpt: "אם יש לך כלי ליצירת וידאו, צור את הסרטון. אחרת, צור תסריט סצנה-אחר-סצנה ופרומפט וידאו לכל סצנה.",
  gemini: "אם יש לך כלי ליצירת וידאו, צור את הסרטון. אחרת, צור תסריט סצנה-אחר-סצנה ופרומפט וידאו לכל סצנה.",
  claude:
    "צור קובץ HTML אחד עם אנימציה של הסצנות (מעברים, כיתובים ומספרים מונפשים), בגודל 1080×1920, שמשתמש בתמונות שצירפתי לפי הסדר, ושאפשר להקליט כסרטון.",
};
const PHOTOS_LINE = "השתמש בתמונות שצירפתי לפי הסדר. אם לא צורפו, השתמש ברקעים צבעוניים בהשראת היעד.";

/** One line, trimmed to `max` characters at a word boundary when possible, with "…". */
export function shortQuote(text: string | null | undefined, max = QUOTE_MAX): string {
  const t = (text ?? "").replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space >= max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, "")}…`;
}

/** "05.11.2026 עד 16.11.2026": no dash range, so RTL chat text keeps the order. "" without dates. */
export function promptDates(start: string | null, end: string | null): string {
  const d = (iso: string | null) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
    return m ? `${m[3]}.${m[2]}.${m[1]}` : null;
  };
  const a = d(start), b = d(end);
  return a && b ? `${a} עד ${b}` : "";
}

/** "כ-1,230 ק״מ" (kmNumber rounding, without the "~" that flips in RTL text). */
const promptKm = (km: number) => `כ-${kmNumber(km).replace(/^~/, "")} ק״מ`;

const defaultMoney = (n: number) => `₪${Math.round(n).toLocaleString("en-US")}`;

export type VideoScene = { from: number; to: number; text: string };

type Detail = {
  /** Top places per city (2–3; 0 drops the list). */
  perCity: number;
  /** Quote length; 0 drops the quotes. */
  quote: number;
  /** How many "הכי טובים". */
  best: number;
  /** How many cities get their own chapter / line. */
  cities: number;
};

/** Scenes with start / end seconds that add up to `seconds`. Cities split their time by days. */
export function videoScenes(
  s: TripSummary,
  seconds: VideoLength,
  d: Pick<Detail, "best" | "cities"> = { best: 5, cities: Infinity },
  withMoney = false,
): VideoScene[] {
  const best = s.best.slice(0, d.best);
  const open = Math.round(seconds * 0.1);
  const bestT = best.length > 0 ? Math.round(seconds * 0.17) : 0;
  const nums = Math.round(seconds * 0.13);
  const close = Math.round(seconds * 0.1);
  const rest = seconds - open - bestT - nums - close;

  // Each chapter gets at least 2 seconds; cities that do not fit share one "ועוד" chapter.
  const fit = Math.max(1, Math.min(d.cities, Math.floor(rest / 2)));
  const shown = s.cities.slice(0, s.cities.length > fit ? fit - 1 : fit);
  const others = s.cities.slice(shown.length);
  const chapters: Array<{ text: string; weight: number }> = shown.map((c) => ({
    text: `${c.name} (${dayCountLabel(c.days)}), כיתוב עם שם העיר והמקומות המובילים שלה`,
    weight: Math.max(1, c.days),
  }));
  if (others.length > 0) {
    chapters.push({ text: `ועוד: ${others.map((c) => c.name).join(", ")}`, weight: Math.max(1, others.reduce((a, c) => a + c.days, 0)) });
  }
  if (chapters.length === 0) chapters.push({ text: "רגעים מהדרך, לפי סדר התמונות", weight: 1 });

  // Proportional seconds (2 at least), the remainder to the largest chapters.
  const total = chapters.reduce((a, c) => a + c.weight, 0);
  const base = chapters.map((c) => Math.max(2, Math.floor((rest * c.weight) / total)));
  let left = rest - base.reduce((a, b) => a + b, 0);
  const order = chapters.map((_, i) => i).sort((a, b) => chapters[b].weight - chapters[a].weight || a - b);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--) base[order[k]]++;
  for (let k = order.length - 1; left < 0; k = (k - 1 + order.length) % order.length) {
    if (base[order[k]] > 2) {
      base[order[k]]--;
      left++;
    } else if (base.every((b) => b <= 2)) break;
  }

  const scenes: VideoScene[] = [];
  let t = 0;
  const push = (len: number, text: string) => {
    scenes.push({ from: t, to: t + len, text });
    t += len;
  };
  const dates = promptDates(s.start, s.end);
  push(open, `פתיחה: "${s.title}"${s.destination ? `, ${s.destination}` : ""}${dates ? `, ${dates}` : ""}`);
  chapters.forEach((c, i) => push(base[i], `פרק: ${c.text}`));
  if (bestT > 0) push(bestT, `הכי טובים: ${best.map((b) => b.name).join(", ")}`);
  push(nums, `במספרים: ימים, ק״מ${withMoney ? ", מקומות וסה״כ ההוצאות" : " ומקומות"}, כמספרים גדולים שעולים מ-0`);
  push(seconds - t, "סגירה: תמונה אחרונה, שם הטיול ו\"עד הטיול הבא ✈️\"");
  return scenes;
}

function render(s: TripSummary, o: VideoPromptOptions, d: Detail): string {
  const money = o.money ?? defaultMoney;
  const style = VIDEO_STYLES.find((x) => x.id === o.style) ?? VIDEO_STYLES[0];
  const days = s.phase === "during" ? s.daysCounted : s.tripDays;
  const dates = promptDates(s.start, s.end);
  const L: string[] = [];

  L.push(`צור סרטון סיכום טיול קצר (רילס/סטורי) מהטיול שלנו.`);
  L.push("");
  L.push("🎬 פורמט");
  L.push(`- אנכי 9:16 (1080×1920), באורך ${o.seconds} שניות.`);
  L.push(`- סגנון ${style.label}: ${style.keywords}.`);
  L.push("- כיתובים בעברית (מימין לשמאל), קצרים: עד 5 מילים לכיתוב.");
  L.push("- מספרים גדולים ובולטים על המסך.");

  L.push("");
  L.push("🧳 הטיול");
  L.push(`- שם: ${s.title}`);
  if (s.destination) L.push(`- יעד: ${s.destination}`);
  if (dates) L.push(`- תאריכים: ${dates}${s.phase === "during" ? " (הטיול עדיין בעיצומו)" : ""}`);
  L.push(`- ${dayCountLabel(days)} · ${promptKm(s.km)} · ${s.visited.length} מקומות`);
  if (s.cities.length > 0) {
    const shown = s.cities.slice(0, d.cities).map((c) => `${c.name} (${dayCountLabel(c.days)})`);
    const more = s.cities.length - shown.length;
    L.push(`- ערים לפי הסדר: ${shown.join(" ← ")}${more > 0 ? ` ועוד ${more}` : ""}`);
  }

  const best = s.best.slice(0, d.best);
  const perCity = s.cities.slice(0, d.cities).filter((c) => d.perCity > 0 && c.topNames.length > 0);
  if (best.length > 0 || perCity.length > 0) {
    L.push("");
    L.push("⭐ רגעי שיא");
    best.forEach((b, i) => {
      const q = d.quote > 0 ? shortQuote(b.review, d.quote) : "";
      L.push(`${i + 1}. ${b.name}${b.city ? ` (${b.city})` : ""} · ${b.rating}★${q ? ` · "${q}"` : ""}`);
    });
    if (perCity.length > 0) {
      L.push("מובילים בכל עיר:");
      for (const c of perCity) L.push(`- ${c.name}: ${c.topNames.slice(0, d.perCity).join(", ")}`);
    }
  }

  if (o.includeMoney && s.money.total > 0) {
    L.push("");
    L.push("💰 הוצאות");
    const parts = [`סה״כ ${money(s.money.total)}`];
    if (s.money.avgPerDay != null) parts.push(`ממוצע ליום ${money(s.money.avgPerDay)}`);
    if (s.money.budgetDiff?.kind === "under") parts.push(`סיימנו עם עודף של ${money(s.money.budgetDiff.amount)}`);
    L.push(`- ${parts.join(" · ")}`);
  }

  L.push("");
  L.push(`🎞️ מבנה סצנות (סה״כ ${o.seconds} שנ׳, זמנים משוערים)`);
  videoScenes(s, o.seconds, d, o.includeMoney && s.money.total > 0).forEach((sc, i) => {
    L.push(`${i + 1}. ${sc.from}–${sc.to} שנ׳ · ${sc.text}`);
  });

  L.push("");
  L.push("🛠️ הוראות");
  L.push(`- ${TOOL_LINES[o.tool]}`);
  L.push(`- ${PHOTOS_LINE}`);
  return L.join("\n");
}

/** Details dropped in order until the prompt fits PROMPT_MAX. */
const LEVELS: Detail[] = [
  { perCity: 3, quote: QUOTE_MAX, best: 5, cities: Infinity },
  { perCity: 2, quote: QUOTE_MAX, best: 5, cities: Infinity },
  { perCity: 2, quote: 50, best: 5, cities: Infinity },
  { perCity: 2, quote: 50, best: 5, cities: 8 },
  { perCity: 0, quote: 40, best: 4, cities: 8 },
  { perCity: 0, quote: 0, best: 3, cities: 6 },
  { perCity: 0, quote: 0, best: 3, cities: 4 },
];

/** The Hebrew video prompt for the chosen tool, length, style and money option. */
export function buildVideoPrompt(summary: TripSummary, options: VideoPromptOptions): string {
  let out = "";
  for (const d of LEVELS) {
    out = render(summary, options, d);
    if (out.length <= PROMPT_MAX) return out;
  }
  return out;
}
