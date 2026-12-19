/**
 * The planning brief for a first AI itinerary: one pure function used by both the copy/paste flow
 * (export-to-ai.ts → ImportAISheet) and the MCP tool get_planning_brief (mcp.server.ts).
 * Input is a plain, normalized snapshot of the trip; no I/O here.
 */

// ---------- traveler profile (shared with every export prompt) ----------
const PACE_LABELS: Record<string, string> = {
  relaxed: "רגוע — ימים שקטים, פחות מ-3 פעילויות ביום",
  balanced: "מאוזן — חצי יום מובנה, חצי חופשי",
  intensive: "אינטנסיבי — מקסימום פעילויות, כל רגע מנוצל",
};

const FOOD_BUDGET_LABELS: Record<string, string> = {
  budget: "חסכוני — רחוב ואוכל מקומי",
  medium: "בינוני — מסעדות מקומיות טובות",
  splurge: "פרמיום — חוויות קולינריות",
};

const INTEREST_LABELS: Record<string, string> = {
  food: "אוכל",
  culture: "תרבות",
  nature: "טבע",
  shopping: "קניות",
  experiences: "חוויות",
  history: "היסטוריה",
};

export type TravelerProfile = {
  travel_pace?: string | null;
  travel_interests?: string[] | null;
  food_budget?: string | null;
  travel_notes?: string | null;
};

/** "👤 פרופיל המטיילים" block placed near the top of every export prompt. */
export function travelerProfileLines(trip: TravelerProfile): string[] {
  const interests = (trip.travel_interests ?? []).map((i) => INTEREST_LABELS[i] ?? i);
  const lines: string[] = [
    "👤 פרופיל המטיילים:",
    `- קצב: ${PACE_LABELS[trip.travel_pace ?? "balanced"] ?? PACE_LABELS.balanced}`,
    `- תחומי עניין: ${interests.length ? interests.join(", ") : "לא צוין"}`,
    `- תקציב אוכל: ${FOOD_BUDGET_LABELS[trip.food_budget ?? "medium"] ?? FOOD_BUDGET_LABELS.medium}`,
  ];
  if (trip.travel_notes?.trim()) lines.push(`- הערות: ${trip.travel_notes.trim()}`);
  lines.push("");
  return lines;
}

// ---------- input ----------
export type BriefTrip = TravelerProfile & {
  destination?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  num_travelers?: number | null;
};
export type BriefDay = { day_number: number; date: string; city_label: string | null };
export type BriefEntry = { date: string; entry_type: string; title: string; time_of_day: string | null };
export type BriefHotel = { name: string; city: string | null; checkin_date: string | null; checkout_date: string | null };
export type BriefPlace = {
  id: string;
  name: string;
  type: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
};
export type BriefInput = {
  trip: BriefTrip;
  days: BriefDay[];
  entries: BriefEntry[];
  hotels: BriefHotel[];
  places: BriefPlace[];
  /** When the entries themselves are not available (very large trips): entries per date. */
  entryCountByDate?: Record<string, number>;
};

export type BriefMode = "mcp" | "paste";

/** Pending proposals a trip may hold (api quota); days beyond it are sent in batches. */
export const PENDING_PROPOSALS_MAX = 20;
export const BATCH_DAYS = 15;
const PLACES_MAX = 300;
const FIXED_TITLES_MAX = 4;

// ---------- rules ----------
/** The day's city: its own city_label, else the city of the hotel of that night (check-in ≤ date < check-out). */
export function cityForDay(day: Pick<BriefDay, "date" | "city_label">, hotels: BriefHotel[]): string | null {
  const own = day.city_label?.trim();
  if (own) return own;
  const h = hotels.find((x) => x.checkin_date && x.checkout_date && x.checkin_date <= day.date && day.date < x.checkout_date && x.city?.trim());
  return h?.city?.trim() ?? null;
}

/** The hotel of that night, if any. */
export function hotelForNight(date: string, hotels: BriefHotel[]): BriefHotel | null {
  return hotels.find((x) => x.checkin_date && x.checkout_date && x.checkin_date <= date && date < x.checkout_date) ?? null;
}

const short = (s: string, n: number) => {
  const t = s.trim().replace(/\s+/g, " ");
  return t.length <= n ? t : `${t.slice(0, n - 1)}…`;
};
const coord = (n: number) => String(Math.round(n * 1e6) / 1e6);
const sortedByTime = (a: BriefEntry, b: BriefEntry) => (a.time_of_day ?? "99:99").localeCompare(b.time_of_day ?? "99:99");

export type BriefStats = { totalDays: number; emptyDays: number; fixedDays: number; places: number; batched: boolean };

export function briefStats(input: BriefInput): BriefStats {
  const counts = countsByDate(input);
  const empty = input.days.filter((d) => !counts[d.date]).length;
  return {
    totalDays: input.days.length,
    emptyDays: empty,
    fixedDays: input.days.length - empty,
    places: input.places.length,
    batched: empty > PENDING_PROPOSALS_MAX,
  };
}

function countsByDate(input: BriefInput): Record<string, number> {
  if (input.entryCountByDate) return input.entryCountByDate;
  const c: Record<string, number> = {};
  for (const e of input.entries) c[e.date] = (c[e.date] ?? 0) + 1;
  return c;
}

// ---------- the brief ----------
export function generatePlanningBrief(input: BriefInput, mode: BriefMode): string {
  const { trip, days, hotels } = input;
  const counts = countsByDate(input);
  const entriesByDate = new Map<string, BriefEntry[]>();
  for (const e of input.entries) entriesByDate.set(e.date, [...(entriesByDate.get(e.date) ?? []), e]);
  const stats = briefStats(input);
  const last = days.length ? days[days.length - 1].day_number : 0;
  const dayNum = new Map(days.map((d) => [d.date, d.day_number]));

  const L: string[] = [];
  L.push(`🧭 בריף לתכנון מסלול ראשוני — ${trip.destination || "יעד לא צוין"}`);
  L.push(`${days.length} ימים${trip.start_date && trip.end_date ? ` | ${trip.start_date} עד ${trip.end_date}` : ""}${trip.num_travelers ? ` | ${trip.num_travelers} מטיילים` : ""}`);
  L.push("");
  L.push(...travelerProfileLines(trip));

  // days
  L.push("📅 ימים (תאריך ועיר):");
  for (const d of days) {
    const city = cityForDay(d, hotels);
    const n = counts[d.date] ?? 0;
    L.push(`- יום ${d.day_number} | ${d.date} | ${city ?? "עיר לא ידועה"}${n ? " | קבוע" : " | ריק"}`);
  }
  L.push("");

  // hotels
  L.push("🏨 מלונות:");
  if (!hotels.length) L.push("- (לא הוזנו מלונות)");
  for (const h of hotels) L.push(`- ${h.name} | ${h.city ?? "—"} | ${h.checkin_date ?? "?"} → ${h.checkout_date ?? "?"}`);
  L.push("");

  // flights
  const flights = input.entries.filter((e) => e.entry_type === "flight");
  if (flights.length) {
    L.push("✈️ טיסות:");
    for (const f of [...flights].sort((a, b) => a.date.localeCompare(b.date) || sortedByTime(a, b))) {
      const n = dayNum.get(f.date);
      const role = n === 1 ? "נחיתה" : n === last ? "המראה" : "טיסה";
      L.push(`- ${role} | יום ${n ?? "?"} (${f.date})${f.time_of_day ? ` ${f.time_of_day}` : ""} | ${short(f.title, 80)}`);
    }
    L.push("");
  }

  // fixed days
  const fixed = days.filter((d) => counts[d.date]);
  if (fixed.length) {
    L.push("📌 ימים קבועים — אל תחליף אותם, תכנן סביבם:");
    for (const d of fixed) {
      const list = (entriesByDate.get(d.date) ?? []).sort(sortedByTime);
      const titles = list.slice(0, FIXED_TITLES_MAX).map((e) => `${e.time_of_day ? `${e.time_of_day} ` : ""}${short(e.title, 40)}`);
      const more = (counts[d.date] ?? 0) - titles.length;
      L.push(`- יום ${d.day_number} (${d.date}): ${titles.length ? titles.join("; ") : `${counts[d.date]} רשומות`}${titles.length && more > 0 ? ` (+${more})` : ""}`);
    }
    L.push("");
  }

  // saved places by city
  L.push("⭐ מקומות שמורים לפי עיר (id בסוגריים):");
  if (!input.places.length) L.push("- (אין מקומות שמורים)");
  const byCity = new Map<string, BriefPlace[]>();
  for (const p of input.places.slice(0, PLACES_MAX)) {
    const k = p.city?.trim() || "ללא עיר";
    byCity.set(k, [...(byCity.get(k) ?? []), p]);
  }
  for (const [city, list] of [...byCity.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    L.push(`${city}:`);
    for (const p of list) {
      const loc = p.latitude != null && p.longitude != null ? ` | ${coord(p.latitude)},${coord(p.longitude)}` : " | אין קואורדינטות";
      L.push(`- [${p.id}] ${short(p.name, 80)}${p.type ? ` (${p.type})` : ""}${loc}`);
    }
  }
  if (input.places.length > PLACES_MAX) L.push(`(ועוד ${input.places.length - PLACES_MAX} מקומות שלא נכללו)`);
  L.push("");

  // instructions
  L.push("📝 הוראות:");
  L.push("- שבץ קודם את המקומות השמורים, באזור המלון של אותו לילה ובסדר גאוגרפי.");
  L.push("- אל תמציא קואורדינטות.");
  L.push("- אם חסר מידע חיוני (ערים, סדר, מלונות), שאל עד 5 שאלות לפני שאתה מתכנן.");
  L.push("- תכנן רק את הימים הריקים. ימים קבועים לא מחליפים.");
  if (mode === "mcp") {
    L.push("- לכל יום ריק שלח propose_day_plan עם date ו-entries. למקום שמור שלח source_saved_place_id (ה-id מהרשימה), בלי latitude/longitude.");
    L.push("- ליום קבוע אפשר רק להוסיף תחנות עם propose_itinerary_items, אם המשתמש ביקש.");
    L.push("- כל הצעה מחכה לאישור המשתמש באפליקציה. הצג לו את review_url של כל הצעה.");
    if (stats.batched) {
      L.push(`- יש ${stats.emptyDays} ימים ריקים ורק ${PENDING_PROPOSALS_MAX} הצעות יכולות לחכות לאישור בבת אחת: שלח מנה של עד ${BATCH_DAYS} ימים, בקש מהמשתמש לאשר אותם באפליקציה, ורק אז שלח את המנה הבאה.`);
    }
  } else {
    L.push(...pasteFormatLines(days));
  }
  return L.join("\n");
}

/** The import contract of the paste flow, with saved_place_id for saved places. */
function pasteFormatLines(days: BriefDay[]): string[] {
  return [
    "",
    "🔁 פורמט תשובה לייבוא אוטומטי:",
    "בסוף התשובה (אחרי ההסבר בעברית) הוסף בלוק JSON אחד בלבד, עטוף ב-```json:",
    "```json",
    "{",
    '  "version": 1,',
    '  "itinerary": [',
    `    { "day_number": ${days[0]?.day_number ?? 1}, "entries": [`,
    '      { "title": "שם הפעילות בעברית", "entry_type": "attraction", "time_of_day": "09:00",',
    '        "location_name": "Name of the place, City", "description": "טיפ קצר", "saved_place_id": "<id מהרשימה, רק למקום שמור>" }',
    "    ] }",
    "  ]",
    "}",
    "```",
    "- entry_type: attraction | food | transport | note",
    "- time_of_day בפורמט HH:MM. saved_place_id רק למקום מהרשימה, בדיוק כפי שהוא, ועם אותו שם.",
    "- day_number רק של ימים ריקים מהרשימה למעלה.",
    "- בלי קואורדינטות בתשובה: TravelWay לוקחת אותן מהמקום השמור.",
  ];
}

// ---------- the itinerary screen's first-plan card ----------
export const INITIAL_PLAN_MESSAGE = "תבנה לי מסלול ראשוני לטיול שלי ב-TravelWay";

/** The card shows when most days have no stops yet (more than half of them). */
export function isMostlyEmpty(dayIds: string[], countByDay: Record<string, number | undefined>): boolean {
  if (!dayIds.length) return false;
  const empty = dayIds.filter((id) => !countByDay[id]).length;
  return empty * 2 > dayIds.length;
}
