// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { buildReelPlan, planText } from "./trip-reel-plan";
import { buildVideoPrompt, PROMPT_ASK, promptDates, VIDEO_TOOLS } from "./trip-video-prompt";

function summary(over = {}) {
  return {
    phase: "after",
    title: "תאילנד 2026",
    destination: "תאילנד",
    start: "2026-11-05",
    end: "2026-11-07",
    tripDays: 3,
    daysCounted: 3,
    cities: [{ name: "בנגקוק", days: 3, visitedCount: 1, topNames: ["וואט פו"], avgPerDay: 400, center: null }],
    route: [],
    visited: [{ id: "rec:x-id-123", name: "וואט פו", recId: "uuid-1", rating: 5, review: "מדהים", date: "2026-11-06", order: 0, city: "בנגקוק", point: null, sources: ["rec"], type: "attraction" }],
    km: 12,
    best: [],
    money: { total: 15432, avgPerDay: 1286, priciestDay: null, topCategories: [], budget: 20000, budgetDiff: { kind: "under", amount: 4568 } },
    visits: [],
    countedDays: ["2026-11-05", "2026-11-06", "2026-11-07"].map((date, i) => ({ id: `day-uuid-${i}`, date, city: "בנגקוק", flight: false })),
    ...over,
  };
}

describe("buildVideoPrompt", () => {
  test("asks to fit the attached media into the chosen plan, then the plan", () => {
    const s = summary();
    for (const format of ["daily", "numbers"]) {
      const plan = buildReelPlan(s, format, 1);
      const p = buildVideoPrompt(s, plan, "claude");
      expect(p.startsWith(PROMPT_ASK)).toBe(true);
      expect(p).toContain("צירפתי תמונות וקליפים מהטיול. עזור לי לשבץ אותם בתוכנית הרילס הזו: לכל סלוט, איזו מדיה מתאימה הכי טוב ולמה, והצע שיפורים לכיתובים ולהוק.");
      expect(p.endsWith(planText(plan))).toBe(true);
      expect(p).toContain(`הוק: ${plan.hooks[1]}`);
      expect(p).not.toContain("צור את הסרטון");
      expect(p).not.toContain("קובץ HTML");
    }
  });

  test("same text for every tool; trip line without money or ids", () => {
    const s = summary();
    const plan = buildReelPlan(s, "daily");
    const texts = VIDEO_TOOLS.map((t) => buildVideoPrompt(s, plan, t.id));
    expect(new Set(texts).size).toBe(1);
    expect(texts[0]).toContain("🧳 הטיול: תאילנד 2026 · תאילנד · 05.11.2026 עד 07.11.2026 · 3 ימים · ערים: בנגקוק");
    for (const bad of ["₪", "15,432", "uuid", "id-123", "rec:"]) expect(texts[0]).not.toContain(bad);
  });

  test("tools and links", () => {
    expect(VIDEO_TOOLS.map((t) => [t.label, t.url])).toEqual([
      ["ChatGPT", "https://chatgpt.com"],
      ["Claude", "https://claude.ai/new"],
      ["Gemini", "https://gemini.google.com"],
    ]);
  });

  test("dates without a dash range", () => {
    expect(promptDates("2026-11-05", "2026-11-16")).toBe("05.11.2026 עד 16.11.2026");
    expect(promptDates(null, "2026-11-16")).toBe("");
    const p = buildVideoPrompt(summary({ start: null, end: null }), buildReelPlan(summary(), "daily"));
    expect(p).toContain("🧳 הטיול: תאילנד 2026 · תאילנד · 3 ימים");
  });
});
