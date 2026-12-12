// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { buildVideoPrompt, PROMPT_MAX, promptDates, QUOTE_MAX, shortQuote, videoScenes } from "./trip-video-prompt";

const place = (name, rating, review, city) => ({
  id: `rec:${name}-id-123`,
  name,
  recId: `uuid-${name}`,
  rating,
  review,
  date: "2026-11-06",
  order: 0,
  city,
  point: null,
  sources: ["rec"],
});

function summary(over = {}) {
  return {
    phase: "after",
    title: "תאילנד 2026",
    destination: "תאילנד",
    start: "2026-11-05",
    end: "2026-11-16",
    tripDays: 12,
    daysCounted: 12,
    cities: [
      { name: "בנגקוק", days: 4, visitedCount: 5, topNames: ["וואט פו", "צ'אטוצ'אק", "ג'ים תומפסון"], avgPerDay: 400, center: null },
      { name: "צ'יאנג מאי", days: 5, visitedCount: 4, topNames: ["דוי סוטפ", "שוק הלילה"], avgPerDay: 300, center: null },
      { name: "קו פנגן", days: 3, visitedCount: 2, topNames: ["חוף בוטל"], avgPerDay: 500, center: null },
    ],
    route: [],
    visited: Array.from({ length: 11 }, (_, i) => place(`מקום ${i}`, null, null, null)),
    km: 1234.5,
    best: [
      place("וואט פו", 5, "הבודהה השוכב מדהים, הגענו מוקדם בבוקר ולא היה אף אחד. חובה להגיע לפני שמונה כדי להספיק הכול בשקט", "בנגקוק"),
      place("דוי סוטפ", 5, "נוף מטורף", "צ'יאנג מאי"),
      place("שוק הלילה", 4, null, "צ'יאנג מאי"),
    ],
    money: {
      total: 15432,
      avgPerDay: 1286,
      priciestDay: null,
      topCategories: [],
      budget: 20000,
      budgetDiff: { kind: "under", amount: 4568 },
    },
    visits: [],
    countedDays: [{ id: "day-uuid-1", date: "2026-11-05", city: "בנגקוק" }],
    ...over,
  };
}

const opts = (o = {}) => ({ tool: "chatgpt", seconds: 30, style: "energetic", includeMoney: false, ...o });

describe("buildVideoPrompt", () => {
  test("format, trip data and cities in order with their days", () => {
    const p = buildVideoPrompt(summary(), opts());
    expect(p).toContain("9:16");
    expect(p).toContain("באורך 30 שניות");
    expect(p).toContain("כיתובים בעברית");
    expect(p).toContain("מספרים גדולים");
    expect(p).toContain("שם: תאילנד 2026");
    expect(p).toContain("יעד: תאילנד");
    expect(p).toContain("תאריכים: 05.11.2026 עד 16.11.2026");
    expect(p).toContain("12 ימים · כ-1,230 ק״מ · 11 מקומות");
    expect(p).toContain("בנגקוק (4 ימים) ← צ'יאנג מאי (5 ימים) ← קו פנגן (3 ימים)");
  });

  test("no ids in the prompt", () => {
    const p = buildVideoPrompt(summary(), opts({ includeMoney: true }));
    expect(p).not.toContain("uuid");
    expect(p).not.toContain("id-123");
    expect(p).not.toContain("rec:");
  });

  test("each tool gets its own instructions, all get the photos line", () => {
    const photos = "השתמש בתמונות שצירפתי לפי הסדר. אם לא צורפו, השתמש ברקעים צבעוניים בהשראת היעד.";
    for (const tool of ["chatgpt", "gemini"]) {
      const p = buildVideoPrompt(summary(), opts({ tool }));
      expect(p).toContain("אם יש לך כלי ליצירת וידאו, צור את הסרטון. אחרת, צור תסריט סצנה-אחר-סצנה ופרומפט וידאו לכל סצנה.");
      expect(p).not.toContain("קובץ HTML");
      expect(p).toContain(photos);
    }
    const c = buildVideoPrompt(summary(), opts({ tool: "claude" }));
    expect(c).toContain("צור קובץ HTML אחד עם אנימציה של הסצנות");
    expect(c).toContain("1080×1920");
    expect(c).toContain("שאפשר להקליט כסרטון");
    expect(c).not.toContain("אם יש לך כלי ליצירת וידאו");
    expect(c).toContain(photos);
  });

  test("each style adds its keywords", () => {
    expect(buildVideoPrompt(summary(), opts({ style: "energetic" }))).toContain("whip pan");
    expect(buildVideoPrompt(summary(), opts({ style: "cinematic" }))).toContain("Ken Burns");
    expect(buildVideoPrompt(summary(), opts({ style: "nostalgic" }))).toContain("גרעין פילם");
  });

  for (const seconds of [30, 60]) {
    test(`${seconds} seconds: scenes in order and adding up to the length`, () => {
      const p = buildVideoPrompt(summary(), opts({ seconds }));
      expect(p).toContain(`באורך ${seconds} שניות`);
      expect(p).toContain(`סה״כ ${seconds} שנ׳`);
      const sc = videoScenes(summary(), seconds);
      expect(sc[0].from).toBe(0);
      expect(sc[sc.length - 1].to).toBe(seconds);
      for (let i = 1; i < sc.length; i++) expect(sc[i].from).toBe(sc[i - 1].to);
      for (const x of sc) expect(x.to - x.from).toBeGreaterThanOrEqual(2);
      expect(sc[0].text).toStartWith("פתיחה");
      expect(sc.map((x) => x.text.split(":")[0])).toEqual(["פתיחה", "פרק", "פרק", "פרק", "הכי טובים", "במספרים", "סגירה"]);
      // Chapters by days: צ'יאנג מאי (5) gets the most, קו פנגן (3) the least.
      const len = (i) => sc[i].to - sc[i].from;
      expect(len(2)).toBeGreaterThan(len(1));
      expect(len(1)).toBeGreaterThanOrEqual(len(3));
    });
  }

  test("money off: no amounts at all", () => {
    const p = buildVideoPrompt(summary(), opts({ includeMoney: false }));
    expect(p).not.toContain("💰");
    expect(p).not.toContain("₪");
    expect(p).not.toContain("15,432");
    expect(p).not.toContain("עודף");
    expect(p).not.toContain("הוצאות");
  });

  test("money on: total, average per day and the amount left over", () => {
    const p = buildVideoPrompt(summary(), opts({ includeMoney: true }));
    expect(p).toContain("סה״כ ₪15,432 · ממוצע ליום ₪1,286 · סיימנו עם עודף של ₪4,568");
    expect(p).toContain("במספרים: ימים, ק״מ, מקומות וסה״כ ההוצאות");
    const custom = buildVideoPrompt(summary(), opts({ includeMoney: true, money: (n) => `${n}$` }));
    expect(custom).toContain("סה״כ 15432$");
  });

  test("money on without left over (overspent) or without expenses", () => {
    const over = summary({ money: { ...summary().money, budgetDiff: { kind: "over", amount: 100 } } });
    expect(buildVideoPrompt(over, opts({ includeMoney: true }))).not.toContain("עודף");
    const none = summary({ money: { total: 0, avgPerDay: null, priciestDay: null, topCategories: [], budget: null, budgetDiff: null } });
    expect(buildVideoPrompt(none, opts({ includeMoney: true }))).not.toContain("💰");
  });

  test("best: rating and quote; no best: no best scene, cities still listed", () => {
    const p = buildVideoPrompt(summary(), opts());
    expect(p).toContain("1. וואט פו (בנגקוק) · 5★ · \"");
    expect(p).toContain("2. דוי סוטפ (צ'יאנג מאי) · 5★ · \"נוף מטורף\"");
    expect(p).toContain("3. שוק הלילה (צ'יאנג מאי) · 4★");
    expect(p).toContain("- בנגקוק: וואט פו, צ'אטוצ'אק, ג'ים תומפסון");

    const none = summary({ best: [] });
    const q = buildVideoPrompt(none, opts());
    expect(q).not.toContain("הכי טובים:");
    expect(q).toContain("⭐ רגעי שיא");
    expect(q).toContain("- צ'יאנג מאי: דוי סוטפ, שוק הלילה");
    expect(videoScenes(none, 30).some((s) => s.text.startsWith("הכי טובים"))).toBe(false);
    expect(videoScenes(none, 30).at(-1).to).toBe(30);

    const bare = summary({ best: [], cities: [] });
    const r = buildVideoPrompt(bare, opts());
    expect(r).not.toContain("⭐");
    expect(r).toContain("רגעים מהדרך");
  });

  test("up to 5 best", () => {
    const many = summary({ best: Array.from({ length: 8 }, (_, i) => place(`טוב ${i}`, 5, null, null)) });
    const p = buildVideoPrompt(many, opts());
    expect(p).toContain("5. טוב 4");
    expect(p).not.toContain("טוב 5");
  });

  test("quotes are cut to 80 characters", () => {
    const long = "א".repeat(30) + " " + "ב".repeat(30) + " " + "ג".repeat(40);
    const q = shortQuote(long);
    expect(q.length).toBeLessThanOrEqual(QUOTE_MAX);
    expect(q.endsWith("…")).toBe(true);
    expect(q).toBe(`${"א".repeat(30)} ${"ב".repeat(30)}…`);
    expect(shortQuote("קצר")).toBe("קצר");
    expect(shortQuote("  שורה\nשנייה ")).toBe("שורה שנייה");
    expect(shortQuote(null)).toBe("");
    expect(shortQuote("x".repeat(200)).length).toBe(QUOTE_MAX);
    const p = buildVideoPrompt(summary({ best: [place("ארוך", 5, long + long, null)] }), opts());
    const line = p.split("\n").find((l) => l.startsWith("1. ארוך"));
    const quote = line.split('"')[1];
    expect(quote.length).toBeLessThanOrEqual(QUOTE_MAX);
  });

  test("normal trips fit; a huge trip is cut down to the maximum", () => {
    for (const tool of ["chatgpt", "claude", "gemini"]) {
      for (const seconds of [30, 60]) {
        expect(buildVideoPrompt(summary(), opts({ tool, seconds, includeMoney: true, style: "cinematic" })).length).toBeLessThanOrEqual(PROMPT_MAX);
      }
    }
    const huge = summary({
      title: "ט".repeat(60),
      cities: Array.from({ length: 20 }, (_, i) => ({
        name: `עיר ארוכה מאוד מספר ${i}`,
        days: 2,
        visitedCount: 3,
        topNames: ["מקום עם שם ארוך מאוד 1", "מקום עם שם ארוך מאוד 2", "מקום עם שם ארוך מאוד 3"],
        avgPerDay: null,
        center: null,
      })),
      best: Array.from({ length: 5 }, (_, i) => place(`מסעדה עם שם ארוך במיוחד ${i}`, 5, "ביקורת ארוכה ".repeat(20), "עיר ארוכה מאוד מספר 1")),
    });
    for (const tool of ["chatgpt", "claude", "gemini"]) {
      for (const seconds of [30, 60]) {
        const p = buildVideoPrompt(huge, opts({ tool, seconds, includeMoney: true, style: "nostalgic" }));
        expect(p.length).toBeLessThanOrEqual(PROMPT_MAX);
        expect(p).toContain("🛠️ הוראות");
        const sc = videoScenes(huge, seconds, { best: 3, cities: 4 });
        expect(sc.at(-1).to).toBe(seconds);
      }
    }
    // Detail is dropped only when needed: the normal trip keeps 3 places per city and full quotes.
    expect(buildVideoPrompt(summary(), opts())).toContain("ג'ים תומפסון");
  });

  test("dates without a dash range; no dates, no dates line", () => {
    expect(promptDates("2026-11-05", "2026-11-16")).toBe("05.11.2026 עד 16.11.2026");
    expect(promptDates(null, "2026-11-16")).toBe("");
    const p = buildVideoPrompt(summary({ start: null, end: null }), opts());
    expect(p).not.toContain("תאריכים:");
    expect(p).toContain("פתיחה: \"תאילנד 2026\", תאילנד\n");
  });

  test("during the trip: days so far", () => {
    const p = buildVideoPrompt(summary({ phase: "during", daysCounted: 7 }), opts());
    expect(p).toContain("7 ימים ·");
    expect(p).toContain("הטיול עדיין בעיצומו");
  });
});
