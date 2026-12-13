/**
 * "תוכנית רילס": an exact edit plan for an Instagram reel, built from the summary page's
 * TripSummary. The user edits in Instagram itself (trending song, cuts on the beat); this only
 * says which clip / photo goes in each slot, for how long, and with which caption.
 * Pure and read-only: no fetches, no writes, no money, no people's names and no ids.
 * Each rule is unit-tested in trip-reel-plan.test.ts.
 *
 * Formats:
 * - "daily" (שנייה מכל יום): hook, "✈️ יוצאים", one slot per counted trip day without a flight,
 *   "🏠 חוזרים". Day slots share the time left: 1 s each at most, shorter with more days, never
 *   past REEL_MAX_SECONDS; past DAILY_MIN_SLOT the days are sampled evenly.
 * - "best" (5 הכי טובים): hook, the rated "הכי טובים" from N down to 1 (name, stars, a quote of at
 *   most QUOTE_WORDS words), 2.5 s each and 3 s for #1, then an ending. Needs BEST_MIN places.
 * - "numbers" (הטיול במספרים): hook, fast cuts per city (3 slots of 0.7 s; 2 slots and down to
 *   0.5 s with many cities, the cities that still do not fit left out), the numbers
 *   (days, cities, km, places) and an ending.
 * Every format: 3 hook variants from the data, a 2–3 line post caption with emoji and 8–12
 * hashtags (Hebrew and English, from the destination and cities). On-screen captions have at most
 * CAPTION_WORDS words; hooks at most HOOK_WORDS.
 */
import { getDestinationTheme } from "./destination-theme";
import { dayCountLabel, kmNumber, type TripSummary, type VisitedPlace } from "./trip-summary";
import { rankVisits } from "./trip-visits";

export type ReelFormat = "daily" | "best" | "numbers";
export type ReelMedia = "clip" | "photo";

export type ReelSlot = {
  /** 1-based slot number. */
  n: number;
  /** Start / end second (tenths). */
  from: number;
  to: number;
  media: ReelMedia;
  /** What to pick, e.g. "קליפ מ-וואט פו". */
  pick: string;
  /** On-screen caption (at most CAPTION_WORDS words; the hook slot at most HOOK_WORDS). */
  text: string;
  /** Second caption line ("best": stars and a short quote). */
  note?: string;
};

export type ReelPlan = {
  format: ReelFormat;
  label: string;
  /** False when the format has no data (e.g. "best" without rated places); `reason` says why. */
  available: boolean;
  reason: string | null;
  hooks: string[];
  slots: ReelSlot[];
  /** Total seconds. */
  total: number;
  /** 2–3 lines with emoji, no money. */
  caption: string;
  hashtags: string[];
};

export const REEL_FORMATS: ReadonlyArray<{ id: ReelFormat; label: string }> = [
  { id: "daily", label: "שנייה מכל יום" },
  { id: "best", label: "5 הכי טובים" },
  { id: "numbers", label: "הטיול במספרים" },
];

export const REEL_MAX_SECONDS = 30;
export const CAPTION_WORDS = 5;
export const HOOK_WORDS = 6;
export const QUOTE_WORDS = 6;
/** Fewest rated places for "5 הכי טובים". */
export const BEST_MIN = 3;
/** Shortest day slot in "שנייה מכל יום"; more days than fit are sampled. */
export const DAILY_MIN_SLOT = 0.3;

// ---------------------------------------------------------------- text helpers

const isWord = (t: string) => /[\p{L}\p{N}]/u.test(t);

/** Words shown on screen (tokens with a letter or digit; "·" and emoji do not count). */
export function screenWords(s: string): number {
  return s.split(/\s+/).filter(isWord).length;
}

/** The first `max` words (separators kept between them). */
export function capWords(s: string, max: number): string {
  const out: string[] = [];
  let n = 0;
  for (const t of s.trim().split(/\s+/)) {
    if (isWord(t)) {
      if (n === max) break;
      n++;
    }
    out.push(t);
  }
  while (out.length && !isWord(out[out.length - 1]) && !/\p{Extended_Pictographic}/u.test(out[out.length - 1])) out.pop();
  return out.join(" ");
}

/** A review cut to `max` words, with "…" when cut. "" without a review. */
export function quoteWords(review: string | null | undefined, max = QUOTE_WORDS): string {
  const words = (review ?? "").replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  if (words.length <= max) return words.join(" ");
  return `${words.slice(0, max).join(" ").replace(/[,.;:!?–-]+$/, "")}…`;
}

const hebrew = (s: string) => /^[֐-׿]/.test(s);
/** "ביפן" / "ב-Japan" / "בטיול". */
const inPlace = (dest: string | null) => (!dest ? "בטיול" : hebrew(dest) ? `ב${dest}` : `ב-${dest}`);
const round1 = (x: number) => Math.round(x * 10) / 10;
const floor1 = (x: number) => Math.floor(x * 10 + 1e-9) / 10;
const kmText = (km: number) => `${kmNumber(km).replace(/^~/, "")} ק״מ`;
const citiesText = (n: number) => (n === 1 ? "עיר אחת" : `${n} ערים`);
const mediaWord = (m: ReelMedia) => (m === "clip" ? "קליפ" : "תמונה");
/** Food reads best as a photo of the dish; everything else as a moving clip. */
const mediaOf = (p: Pick<VisitedPlace, "type"> | null | undefined): ReelMedia => (p?.type === "food" ? "photo" : "clip");

/** Trip day number of `date` (1 = the start date); null without dates. */
function tripDayNumber(start: string | null, date: string): number | null {
  const a = Date.parse(`${start ?? ""}T00:00:00Z`);
  const b = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return null;
  return Math.round((b - a) / 86_400_000) + 1;
}

// ---------------------------------------------------------------- hashtags

const COUNTRY_EN: ReadonlyArray<[string, string]> = [
  ["יפן", "japan"], ["תאילנד", "thailand"], ["איטליה", "italy"], ["צרפת", "france"], ["ספרד", "spain"],
  ["יוון", "greece"], ["פורטוגל", "portugal"], ["וייטנאם", "vietnam"], ["ויאטנם", "vietnam"], ["הודו", "india"],
  ["נפאל", "nepal"], ["סרי לנקה", "srilanka"], ["אינדונזיה", "indonesia"], ["באלי", "bali"], ["פיליפינים", "philippines"],
  ["קוריאה", "korea"], ["סין", "china"], ["גרמניה", "germany"], ["הולנד", "netherlands"], ["אנגליה", "england"],
  ["בריטניה", "uk"], ["ארה\"ב", "usa"], ["ארצות הברית", "usa"], ["מקסיקו", "mexico"], ["פרו", "peru"],
  ["ארגנטינה", "argentina"], ["ברזיל", "brazil"], ["קולומביה", "colombia"], ["קרואטיה", "croatia"], ["גאורגיה", "georgia"],
  ["טורקיה", "turkey"], ["מרוקו", "morocco"], ["מצרים", "egypt"], ["הונגריה", "hungary"], ["צ'כיה", "czechia"],
  ["אוסטריה", "austria"], ["שווייץ", "switzerland"], ["שוויץ", "switzerland"], ["איסלנד", "iceland"], ["נורבגיה", "norway"],
  ["קפריסין", "cyprus"], ["אוסטרליה", "australia"], ["ניו זילנד", "newzealand"], ["ישראל", "israel"], ["דובאי", "dubai"],
];

const tagOf = (s: string) => {
  const t = s.replace(/[^\p{L}\p{N}_]/gu, "");
  return t ? `#${hebrew(t) ? t : t.toLowerCase()}` : "";
};

/** 8–12 hashtags: destination (Hebrew and English), up to 4 cities, then general travel tags. */
export function reelHashtags(s: Pick<TripSummary, "destination" | "cities">): string[] {
  const dest = s.destination?.trim() || null;
  const tags: string[] = [];
  if (dest) {
    const en = hebrew(dest) ? COUNTRY_EN.find(([he]) => dest.includes(he))?.[1] : dest.toLowerCase();
    if (hebrew(dest)) tags.push(tagOf(`טיולב${dest}`), tagOf(dest));
    if (en) tags.push(tagOf(en), tagOf(`${en}travel`));
  }
  for (const c of s.cities.slice(0, 4)) tags.push(tagOf(c.name));
  tags.push("#travel", "#travelreels", "#reels", "#טיול", "#טיולים", "#wanderlust", "#travelgram", "#trip");
  return [...new Set(tags.filter(Boolean))].slice(0, 12);
}

// ---------------------------------------------------------------- plan

type Draft = Omit<ReelSlot, "n" | "from" | "to"> & { len: number };

function timed(drafts: Draft[]): ReelSlot[] {
  let t = 0;
  return drafts.map((d, i) => {
    const from = round1(t);
    t += d.len;
    const { len: _len, ...rest } = d;
    return { ...rest, n: i + 1, from, to: round1(t) };
  });
}

/** The days counted so far (whole trip after it). */
const tripLength = (s: TripSummary) => (s.phase === "during" ? s.daysCounted : s.tripDays);

function hooksFor(s: TripSummary, format: ReelFormat, best: VisitedPlace[], total: number): string[] {
  const days = dayCountLabel(tripLength(s));
  const where = inPlace(s.destination);
  const pov = `POV: ${days} ${where}`;
  let list: string[];
  if (format === "daily") {
    list = [pov, `${days} ב-${Math.floor(total)} שניות`, `שנייה מכל יום ${where}`];
  } else if (format === "best") {
    // Only the #1 place decides: "the best we ate" must really be food.
    const food = best[0]?.type === "food";
    list = [
      `${best.length} המקומות הכי טובים ${where}`,
      food ? `הכי טוב שאכלנו ${where}? חכו לסוף` : `המקום הכי טוב ${where}? חכו לסוף`,
      pov,
    ];
  } else {
    const n = s.cities.length;
    list = [
      n > 0 ? `${days}. ${citiesText(n)}. טיול אחד.` : `${days}. טיול אחד.`,
      s.km > 0 ? `${kmText(s.km)} ${where}` : `${s.visited.length} מקומות ${where}`,
      pov,
    ];
  }
  return list.map((h) => capWords(h, HOOK_WORDS));
}

function captionFor(s: TripSummary, format: ReelFormat, best: VisitedPlace[]): string {
  const emoji = getDestinationTheme(s.destination ?? "").emoji || "✈️";
  const route = s.cities.slice(0, 4).map((c) => c.name);
  const first = `${emoji} ${dayCountLabel(tripLength(s))} ${inPlace(s.destination)}${route.length > 1 ? ` · ${route.join(" ← ")}${s.cities.length > 4 ? " ועוד" : ""}` : ""}`;
  const second =
    format === "daily"
      ? "שנייה אחת מכל יום, מההתחלה ועד הסוף 🎬"
      : format === "best"
        ? `${best.length} המקומות הכי טובים שלנו ⭐ איזה הייתם בוחרים?`
        : `${s.km > 0 ? `${kmText(s.km)}, ` : ""}${s.visited.length} מקומות ואינסוף זיכרונות 🧳`;
  return [first, second, "שמרו לטיול הבא 📌"].join("\n");
}

function dailySlots(s: TripSummary): Draft[] {
  const hookLen = 1;
  const endLen = 1.5;
  let days = s.countedDays.filter((d) => !d.flight);
  const room = REEL_MAX_SECONDS - hookLen - endLen;
  // "✈️ יוצאים" takes one day slot.
  const maxSlots = Math.floor(room / DAILY_MIN_SLOT + 1e-9) - 1;
  if (days.length > maxSlots) {
    const k = maxSlots;
    days = Array.from({ length: k }, (_, i) => days[Math.round((i * (days.length - 1)) / (k - 1))]);
  }
  const len = Math.max(DAILY_MIN_SLOT, Math.min(1, floor1(room / (days.length + 1))));
  const drafts: Draft[] = [
    { len: hookLen, media: "clip", pick: "הקליפ הכי חזק, עם תנועה", text: "" },
    { len, media: "clip", pick: "קליפ מהמטוס או מהשדה", text: "✈️ יוצאים" },
  ];
  for (const d of days) {
    const top = rankVisits(s.visited.filter((v) => v.date === d.date))[0] ?? null;
    const num = tripDayNumber(s.start, d.date);
    const media = mediaOf(top);
    const pick = top ? `${mediaWord(media)} מ-${top.name}` : d.city ? `קליפ מהרחובות של ${d.city}` : "קליפ מהיום הזה";
    const text = capWords(num != null ? `יום ${num}${d.city ? ` · ${d.city}` : ""}` : d.city ?? "", CAPTION_WORDS);
    drafts.push({ len, media, pick, text });
  }
  drafts.push({ len: endLen, media: "photo", pick: "התמונה הכי חזקה מהטיול", text: "🏠 חוזרים" });
  return drafts;
}

function bestSlots(best: VisitedPlace[]): Draft[] {
  const drafts: Draft[] = [{ len: 1.5, media: "clip", pick: "קליפ עם תנועה, בלי לגלות את מקום 1", text: "" }];
  for (let i = best.length; i >= 1; i--) {
    const b = best[i - 1];
    const media = mediaOf(b);
    const q = quoteWords(b.review);
    drafts.push({
      len: i === 1 ? 3 : 2.5,
      media,
      pick: `${mediaWord(media)} מ-${b.name}`,
      text: capWords(`${i}. ${b.name}`, CAPTION_WORDS),
      note: `${"★".repeat(Math.max(0, Math.min(5, b.rating ?? 0)))}${q ? ` "${q}"` : ""}`,
    });
  }
  drafts.push({ len: 2, media: "photo", pick: "התמונה הכי חזקה מהטיול", text: "איזה הייתם בוחרים?" });
  return drafts;
}

function numbersSlots(s: TripSummary): Draft[] {
  const numbers = [
    dayCountLabel(tripLength(s)),
    s.cities.length > 0 ? citiesText(s.cities.length) : null,
    s.km > 0 ? kmText(s.km) : null,
    s.visited.length > 0 ? `${s.visited.length} מקומות` : null,
  ].filter((x): x is string => !!x);
  const hookLen = 1;
  const endLen = 1.5;
  const room = REEL_MAX_SECONDS - hookLen - numbers.length - endLen;
  const groups = s.cities.length > 0 ? s.cities.map((c) => ({ name: c.name, places: c.topNames })) : [{ name: "", places: [] as string[] }];
  let per = 3;
  if (room / (groups.length * 3) < 0.5) per = 2;
  const fit = groups.slice(0, Math.max(1, Math.floor(room / (per * 0.5) + 1e-9)));
  // Fast cuts: 0.7 s per slot, down to 0.5 s when many cities share the time.
  const len = Math.max(0.5, Math.min(0.7, floor1(room / (fit.length * per))));

  const drafts: Draft[] = [{ len: hookLen, media: "clip", pick: "קליפ עם תנועה מהיום הכי מרשים", text: "" }];
  for (const g of fit) {
    for (let j = 0; j < per; j++) {
      const place = g.places[j];
      const media = mediaOf(place ? s.visited.find((v) => v.name === place) : null);
      const pick = place ? `${mediaWord(media)} מ-${place}` : g.name ? `קליפ נוסף מ${hebrew(g.name) ? "" : "-"}${g.name}` : "קליפ מהדרך";
      drafts.push({ len, media, pick, text: capWords(g.name || "רגעים מהדרך", CAPTION_WORDS) });
    }
  }
  for (const n of numbers) drafts.push({ len: 1, media: "clip", pick: "נוף רחב ברקע, בלי הרבה פרטים", text: n });
  drafts.push({ len: endLen, media: "photo", pick: "התמונה הכי חזקה מהטיול", text: "עד הטיול הבא ✈️" });
  return drafts;
}

/** The plan of one format; the first slot shows hook `hookIndex` (0–2). */
export function buildReelPlan(summary: TripSummary, format: ReelFormat, hookIndex = 0): ReelPlan {
  const label = REEL_FORMATS.find((f) => f.id === format)?.label ?? "";
  const best = summary.best.slice(0, 5);
  const hashtags = reelHashtags(summary);
  if (format === "best" && best.length < BEST_MIN) {
    return {
      format, label, available: false,
      reason: best.length === 0
        ? `עוד לא דירגתם מקומות שביקרתם. דרגו לפחות ${BEST_MIN} מקומות והפורמט ייפתח.`
        : `דירגתם ${best.length === 1 ? "מקום אחד" : `${best.length} מקומות`}. צריך לפחות ${BEST_MIN}.`,
      hooks: [], slots: [], total: 0, caption: "", hashtags: [],
    };
  }
  const drafts = format === "daily" ? dailySlots(summary) : format === "best" ? bestSlots(best) : numbersSlots(summary);
  const total = round1(drafts.reduce((a, d) => a + d.len, 0));
  const hooks = hooksFor(summary, format, best, total);
  drafts[0].text = hooks[Math.max(0, Math.min(hooks.length - 1, hookIndex))];
  return {
    format, label, available: true, reason: null, hooks,
    slots: timed(drafts), total,
    caption: captionFor(summary, format, best),
    hashtags,
  };
}

// ---------------------------------------------------------------- text

/** "0–1 שנ׳" / "1.8–2.6 שנ׳". */
export const slotTime = (x: Pick<ReelSlot, "from" | "to">) => `${x.from}–${x.to} שנ׳`;

/** The post caption and its hashtags, ready to paste. */
export function captionText(plan: ReelPlan): string {
  return `${plan.caption}\n\n${plan.hashtags.join(" ")}`;
}

/** The whole plan as text (for copying and for the AI prompt). */
export function planText(plan: ReelPlan): string {
  if (!plan.available) return `🎬 ${plan.label}: ${plan.reason ?? ""}`;
  const L: string[] = [];
  L.push(`🎬 תוכנית רילס: ${plan.label} (${plan.total} שנ׳, 9:16)`);
  L.push(`הוק: ${plan.slots[0]?.text ?? ""}`);
  L.push(`הוקים אחרים: ${plan.hooks.filter((h) => h !== plan.slots[0]?.text).join(" / ")}`);
  L.push("");
  L.push("סלוטים:");
  for (const x of plan.slots) {
    L.push(`${x.n}. ${slotTime(x)} · ${x.media === "clip" ? "🎥" : "📷"} ${x.pick} · כיתוב: "${x.text}"${x.note ? ` (${x.note})` : ""}`);
  }
  L.push("");
  L.push("כיתוב לפוסט:");
  L.push(captionText(plan));
  return L.join("\n");
}
