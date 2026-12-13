// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import {
  BEST_MIN,
  buildReelPlan,
  capWords,
  CAPTION_WORDS,
  captionText,
  HOOK_WORDS,
  planText,
  quoteWords,
  QUOTE_WORDS,
  REEL_MAX_SECONDS,
  reelHashtags,
  screenWords,
} from "./trip-reel-plan";

const iso = (start, i) => new Date(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);

const place = (name, date, rating, review, city, type = "attraction") => ({
  id: `rec:${name}-id-123`,
  name,
  recId: `uuid-${name}`,
  rating,
  review,
  date,
  order: 0,
  city,
  point: null,
  sources: ["rec"],
  type,
});

/** Japan, `n` days from 2026-04-01; day 1 and day n are flights; cities in blocks. */
function summary({ n = 14, over = {} } = {}) {
  const start = "2026-04-01";
  const dates = Array.from({ length: n }, (_, i) => iso(start, i));
  const names = ["Tokyo", "Kyoto", "Osaka", "Hiroshima"];
  const cityOf = (i) => (i === 0 || i === n - 1 ? null : names[Math.min(3, Math.floor(((i - 1) * 4) / Math.max(1, n - 2)))]);
  const visited = [
    place("Shibuya Sky", dates[1], 5, "נוף מטורף על כל טוקיו בשקיעה, שווה כל שקל", "Tokyo"),
    place("Senso-ji", dates[1], 3, null, "Tokyo"),
    place("Ichiran Ramen", dates[2], 5, "הראמן הכי טוב שאכלנו בחיים", "Tokyo", "food"),
    place("Fushimi Inari", dates[3], 5, "אלפי שערים כתומים", "Kyoto"),
    place("Ginkaku-ji", dates[4], 4, "גן זן שקט", "Kyoto"),
  ];
  return {
    phase: "after",
    title: "יפן 2026",
    destination: "יפן",
    start,
    end: dates[n - 1],
    tripDays: n,
    daysCounted: n,
    cities: [
      { name: "Tokyo", days: 4, visitedCount: 3, topNames: ["Shibuya Sky", "Ichiran Ramen", "Senso-ji"], avgPerDay: 900, center: null },
      { name: "Kyoto", days: 4, visitedCount: 2, topNames: ["Fushimi Inari", "Ginkaku-ji"], avgPerDay: 800, center: null },
      { name: "Osaka", days: 2, visitedCount: 0, topNames: [], avgPerDay: null, center: null },
      { name: "Hiroshima", days: 2, visitedCount: 0, topNames: [], avgPerDay: null, center: null },
    ],
    route: [],
    visited,
    km: 1234.5,
    best: visited.filter((v) => v.rating).sort((a, b) => b.rating - a.rating).slice(0, 5),
    money: { total: 31234, avgPerDay: 2231, priciestDay: null, topCategories: [], budget: 40000, budgetDiff: { kind: "under", amount: 8766 } },
    visits: [],
    countedDays: dates.map((date, i) => ({ id: `day-uuid-${i}`, date, city: cityOf(i), flight: i === 0 || i === n - 1 })),
    ...over,
  };
}

const sum = (plan) => Math.round(plan.slots.reduce((a, x) => a + (x.to - x.from), 0) * 10) / 10;

function common(plan) {
  expect(plan.available).toBe(true);
  expect(plan.hooks.length).toBe(3);
  for (const h of plan.hooks) expect(screenWords(h)).toBeLessThanOrEqual(HOOK_WORDS);
  expect(plan.slots[0].text).toBe(plan.hooks[0]);
  for (const x of plan.slots.slice(1)) expect(screenWords(x.text)).toBeLessThanOrEqual(CAPTION_WORDS);
  expect(plan.slots[0].from).toBe(0);
  for (let i = 1; i < plan.slots.length; i++) expect(plan.slots[i].from).toBe(plan.slots[i - 1].to);
  expect(plan.slots.at(-1).to).toBe(plan.total);
  expect(plan.total).toBeLessThanOrEqual(REEL_MAX_SECONDS);
  expect(plan.slots.map((x) => x.n)).toEqual(plan.slots.map((_, i) => i + 1));
  const lines = plan.caption.split("\n");
  expect(lines.length).toBeGreaterThanOrEqual(2);
  expect(lines.length).toBeLessThanOrEqual(3);
  expect(plan.hashtags.length).toBeGreaterThanOrEqual(8);
  expect(plan.hashtags.length).toBeLessThanOrEqual(12);
  // No money, no ids.
  const all = planText(plan);
  for (const bad of ["₪", "31,234", "31234", "2,231", "8,766", "uuid", "id-123", "rec:", "day-uuid"]) expect(all).not.toContain(bad);
}

describe("buildReelPlan · שנייה מכל יום", () => {
  test("hook, ✈️ יוצאים, one slot per day without flights, 🏠 חוזרים", () => {
    const p = buildReelPlan(summary(), "daily");
    common(p);
    const texts = p.slots.map((x) => x.text);
    expect(texts[1]).toBe("✈️ יוצאים");
    expect(texts.at(-1)).toBe("🏠 חוזרים");
    const days = texts.filter((t) => t.startsWith("יום "));
    expect(days.length).toBe(12);
    expect(days[0]).toBe("יום 2 · Tokyo");
    expect(texts).not.toContain("יום 1");
    expect(texts.some((t) => t.startsWith("יום 14"))).toBe(false);
    for (const x of p.slots.slice(2, -1)) {
      expect(x.to - x.from).toBeGreaterThanOrEqual(0.7);
      expect(x.to - x.from).toBeLessThanOrEqual(1);
    }
  });

  test("the day's top place by rating: clip, or a photo for food; no place: the city", () => {
    const p = buildReelPlan(summary(), "daily");
    const day2 = p.slots.find((x) => x.text === "יום 2 · Tokyo");
    expect(day2.pick).toBe("קליפ מ-Shibuya Sky");
    expect(day2.media).toBe("clip");
    const day3 = p.slots.find((x) => x.text === "יום 3 · Tokyo");
    expect(day3.pick).toBe("תמונה מ-Ichiran Ramen");
    expect(day3.media).toBe("photo");
    const day9 = p.slots.find((x) => x.text.startsWith("יום 9"));
    expect(day9.pick).toMatch(/^קליפ מהרחובות של /);
  });

  for (const n of [31, 45, 120]) {
    test(`${n} days: total at most ${REEL_MAX_SECONDS} s, shorter slots`, () => {
      const p = buildReelPlan(summary({ n }), "daily");
      common(p);
      expect(sum(p)).toBeLessThanOrEqual(REEL_MAX_SECONDS);
      const len = p.slots[2].to - p.slots[2].from;
      expect(len).toBeLessThan(1);
      expect(len).toBeGreaterThanOrEqual(0.3 - 1e-9);
      expect(p.slots.some((x) => /^יום 1 /.test(x.text) || x.text === "יום 1")).toBe(false);
    });
  }

  test("31 days without flights: every day is a slot", () => {
    const s = summary({ n: 31 });
    s.countedDays = s.countedDays.map((d) => ({ ...d, flight: false, city: d.city ?? "Tokyo" }));
    const p = buildReelPlan(s, "daily");
    expect(p.slots.filter((x) => x.text.startsWith("יום ")).length).toBe(31);
    expect(p.total).toBeLessThanOrEqual(REEL_MAX_SECONDS);
  });
});

describe("buildReelPlan · 5 הכי טובים", () => {
  test("hook, from N down to 1 with stars and a short quote, then the ending", () => {
    const p = buildReelPlan(summary(), "best");
    common(p);
    const mid = p.slots.slice(1, -1);
    expect(mid.map((x) => x.text)).toEqual(["5. Senso-ji", "4. Ginkaku-ji", "3. Fushimi Inari", "2. Ichiran Ramen", "1. Shibuya Sky"]);
    expect(mid[0].note).toBe("★★★");
    expect(mid.at(-1).note).toBe('★★★★★ "נוף מטורף על כל טוקיו בשקיעה…"');
    expect(mid[3].media).toBe("photo");
    expect(mid[3].pick).toBe("תמונה מ-Ichiran Ramen");
    for (const x of mid) {
      expect(x.to - x.from).toBeGreaterThanOrEqual(2);
      expect(x.to - x.from).toBeLessThanOrEqual(3);
    }
    expect(p.slots.at(-1).text).toBe("איזה הייתם בוחרים?");
    // #1 (Shibuya Sky) is not food, even though #2 is: the "ate" hook is not offered.
    expect(p.hooks[1]).toBe("המקום הכי טוב ביפן? חכו לסוף");
  });

  test("hook: 'the best we ate' only when the #1 place is food", () => {
    const s = summary();
    const food = s.best.find((b) => b.type === "food");
    s.best = [food, ...s.best.filter((b) => b !== food)];
    expect(s.best[0].type).toBe("food");
    expect(buildReelPlan(s, "best").hooks[1]).toBe("הכי טוב שאכלנו ביפן? חכו לסוף");
    const t = summary();
    expect(t.best[0].type).not.toBe("food");
    expect(buildReelPlan(t, "best").hooks[1]).toBe("המקום הכי טוב ביפן? חכו לסוף");
  });

  test("three best: 3 → 1, the hook counts them", () => {
    const s = summary();
    s.best = s.best.slice(0, 3);
    const p = buildReelPlan(s, "best");
    expect(p.slots.map((x) => x.text).slice(1, -1)).toEqual(["3. Fushimi Inari", "2. Ichiran Ramen", "1. Shibuya Sky"]);
    expect(p.hooks[0]).toBe("3 המקומות הכי טובים ביפן");
  });

  test(`no best (or fewer than ${BEST_MIN}): disabled with a reason`, () => {
    const none = buildReelPlan(summary({ over: { best: [] } }), "best");
    expect(none.available).toBe(false);
    expect(none.reason).toContain("עוד לא דירגתם");
    expect(none.slots).toEqual([]);
    expect(planText(none)).toContain("עוד לא דירגתם");
    const two = buildReelPlan(summary({ over: { best: summary().best.slice(0, 2) } }), "best");
    expect(two.available).toBe(false);
    expect(two.reason).toContain("2 מקומות");
    // The other formats still work without best.
    expect(buildReelPlan(summary({ over: { best: [] } }), "daily").available).toBe(true);
    expect(buildReelPlan(summary({ over: { best: [] } }), "numbers").available).toBe(true);
  });
});

describe("buildReelPlan · הטיול במספרים", () => {
  test("hook, fast cuts per city, the numbers and the ending", () => {
    const p = buildReelPlan(summary(), "numbers");
    common(p);
    const cityTexts = p.slots.slice(1).filter((x) => ["Tokyo", "Kyoto", "Osaka", "Hiroshima"].includes(x.text));
    expect(cityTexts.length).toBe(12);
    for (const x of cityTexts) {
      expect(x.to - x.from).toBeGreaterThanOrEqual(0.5);
      expect(x.to - x.from).toBeLessThanOrEqual(1);
    }
    expect(p.slots.find((x) => x.pick === "תמונה מ-Ichiran Ramen")).toBeTruthy();
    const texts = p.slots.map((x) => x.text);
    expect(texts).toContain("14 ימים");
    expect(texts).toContain("4 ערים");
    expect(texts).toContain("1,230 ק״מ");
    expect(texts).toContain("5 מקומות");
    expect(texts.at(-1)).toBe("עד הטיול הבא ✈️");
    expect(p.hooks[0]).toBe("14 ימים. 4 ערים. טיול אחד.");
  });

  test("many cities: 2 slots each, at least 0.5 s, within 30 s", () => {
    const cities = Array.from({ length: 30 }, (_, i) => ({ name: `City ${i}`, days: 1, visitedCount: 0, topNames: [], avgPerDay: null, center: null }));
    const p = buildReelPlan(summary({ over: { cities } }), "numbers");
    common(p);
    const c0 = p.slots.filter((x) => x.text === "City 0");
    expect(c0.length).toBe(2);
    expect(c0[0].to - c0[0].from).toBeGreaterThanOrEqual(0.5);
  });
});

describe("hooks, captions and hashtags", () => {
  test("hook index picks the first slot's caption", () => {
    const p = buildReelPlan(summary(), "daily", 2);
    expect(p.slots[0].text).toBe(p.hooks[2]);
    expect(p.hooks[0]).toBe("POV: 14 ימים ביפן");
  });

  test("post caption: emoji, route, no money; hashtags Hebrew and English", () => {
    const p = buildReelPlan(summary(), "daily");
    expect(p.caption.split("\n")[0]).toBe("🇯🇵 14 ימים ביפן · Tokyo ← Kyoto ← Osaka ← Hiroshima");
    expect(p.hashtags.slice(0, 4)).toEqual(["#טיולביפן", "#יפן", "#japan", "#japantravel"]);
    expect(p.hashtags).toContain("#kyoto");
    expect(new Set(p.hashtags).size).toBe(p.hashtags.length);
    expect(captionText(p)).toBe(`${p.caption}\n\n${p.hashtags.join(" ")}`);
  });

  test("hashtags without a destination or cities still 8–12", () => {
    const t = reelHashtags({ destination: null, cities: [] });
    expect(t.length).toBeGreaterThanOrEqual(8);
    expect(t.length).toBeLessThanOrEqual(12);
    const latin = reelHashtags({ destination: "Japan", cities: [{ name: "Ho Chi Minh City" }] });
    expect(latin).toContain("#japan");
    expect(latin).toContain("#hochiminhcity");
  });

  test("caption words: long city names are cut to 5 words", () => {
    const s = summary();
    s.countedDays = s.countedDays.map((d) => (d.city ? { ...d, city: "Ho Chi Minh City Center" } : d));
    const p = buildReelPlan(s, "daily");
    const day = p.slots.find((x) => x.text.startsWith("יום 2"));
    expect(day.text).toBe("יום 2 · Ho Chi Minh");
    expect(screenWords(day.text)).toBe(5);
  });

  test("text helpers", () => {
    expect(screenWords("יום 3 · Kyoto")).toBe(3);
    expect(capWords("א ב · ג ד ה ו", 3)).toBe("א ב · ג");
    expect(capWords("עד הטיול הבא ✈️", 5)).toBe("עד הטיול הבא ✈️");
    expect(quoteWords("אחת שתיים שלוש ארבע חמש שש שבע", QUOTE_WORDS)).toBe("אחת שתיים שלוש ארבע חמש שש…");
    expect(quoteWords("קצר")).toBe("קצר");
    expect(quoteWords(null)).toBe("");
  });

  test("during the trip: days so far", () => {
    const p = buildReelPlan(summary({ over: { phase: "during", daysCounted: 6 } }), "numbers");
    expect(p.hooks[2]).toBe("POV: 6 ימים ביפן");
  });
});
