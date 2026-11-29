// @ts-nocheck -- run with `bun test`; bun:test types are not installed (no new deps).
import { describe, expect, test } from "bun:test";
import { computeOutlook } from "./budget-daily";
import { budgetCopy } from "./budget-copy";

const money = (n) => `₪${n.toLocaleString("en-US")}`;
const ex = (expense_date, amount_ils, category = "food") => ({ expense_date, amount_ils, category });
const start = "2026-11-17";
const end = "2026-12-01"; // 15 days; on 11-29: 13 passed, 3 left incl. today
const today = "2026-11-29";
// Prepaid 10,000 + 12,000 on day 1 + 1,000 today → total 23,000, avg 13,000 / 13 = 1,000.
const expenses = [ex("2026-09-01", 10000, "transport"), ex("2026-11-17", 12000), ex(today, 1000)];
const copy = (budget, list = expenses, day = today) => budgetCopy(computeOutlook({ expenses: list, start, end, today: day, budget }), budget, money);

describe("budgetCopy — during the trip", () => {
  test("green: in budget, surplus", () => {
    const c = copy(30000);
    expect(c.status).toBe("good");
    expect(c.title).toBe("אתם בתקציב");
    expect(c.lines).toEqual([
      "נשארו לכם ₪7,000 ל-3 הימים הבאים (כולל היום).",
      "היום: הוצאתם ₪1,000 מתוך ₪2,667, אפשר עוד ₪1,667.",
      "בקצב הזה תסיימו עם ₪5,000 עודף.",
    ]);
    expect(c.forecast).toBe("בקצב הזה תסיימו עם ₪5,000 עודף.");
  });

  test("orange: a bit over (≤5%), today over its share", () => {
    const c = copy(24000); // gap 1,000 ≤ 1,200
    expect(c.status).toBe("warn");
    expect(c.title).toBe("קצת מעל");
    expect(c.lines).toEqual([
      "נשארו לכם ₪1,000 ל-3 הימים הבאים (כולל היום).",
      "היום: הוצאתם ₪1,000 מתוך ₪667, חרגתם ב-₪333.",
      "כדי לעמוד ביעד, נסו להוציא עד ₪500 ליום.",
    ]);
    expect(c.forecast).toBe("כדי לעמוד ביעד, נסו להוציא עד ₪500 ליום.");
  });

  test("red: over, with a daily amount that still reaches the target", () => {
    const c = copy(23500); // gap 1,500 > 1,175
    expect(c.status).toBe("over");
    expect(c.title).toBe("מעל התקציב");
    expect(c.lines[2]).toBe("בקצב הזה תחרגו בכ-₪1,500. כדאי להוריד ל-₪250 ליום.");
    expect(c.forecast).toBe(c.lines[2]);
  });

  test("red: budget already exceeded", () => {
    const c = copy(22000);
    expect(c.lines).toEqual([
      "עברתם את התקציב ב-₪1,000.",
      "היום: הוצאתם ₪1,000 מתוך ₪0, חרגתם ב-₪1,000.",
      "בקצב הזה תחרגו בכ-₪3,000. התקציב כבר נוצל.",
    ]);
  });

  test("negative allowance is shown as ₪0", () => {
    // allowed = (21,000 − 22,000) / 3 < 0 → today is over by the whole ₪1,000
    const c = copy(21000);
    expect(c.lines[1]).toBe("היום: הוצאתם ₪1,000 מתוך ₪0, חרגתם ב-₪1,000.");
  });

  test("last day wording", () => {
    const c = copy(30000, expenses, "2026-12-01");
    expect(c.lines[0]).toBe("נשארו לכם ₪7,000 להיום, היום האחרון של הטיול.");
  });
});

describe("budgetCopy — other states", () => {
  test("no budget: total and average, no forecast", () => {
    const c = copy(0);
    expect(c).toMatchObject({ status: "neutral", title: null, lines: ["הוצאתם עד עכשיו ₪23,000, בממוצע ₪1,000 ליום."], forecast: null });
  });
  test("before the trip", () => {
    const c = copy(30000, expenses.slice(0, 1), "2026-11-01");
    expect(c).toMatchObject({ title: "הטיול עוד לא התחיל", lines: ["יש לכם ₪20,000 ל-15 ימי הטיול, בערך ₪1,333 ליום."], forecast: "יש לכם ₪20,000 ל-15 ימי הטיול, בערך ₪1,333 ליום." });
  });
  test("after the trip", () => {
    expect(copy(30000, expenses, "2026-12-10")).toMatchObject({ status: "good", title: "אתם בתקציב", lines: ["הטיול נגמר. הוצאתם ₪23,000 מתוך ₪30,000.", "נשארו לכם ₪7,000."], forecast: "הטיול נגמר. הוצאתם ₪23,000 מתוך ₪30,000. נשארו לכם ₪7,000." });
    expect(copy(22000, expenses, "2026-12-10").lines[1]).toBe("חרגתם ב-₪1,000.");
  });
  test("no trip dates", () => {
    const c = budgetCopy(computeOutlook({ expenses, start: null, end: null, today, budget: 1 }), 1, money);
    expect(c.lines).toEqual(["כדי לראות תחזית צריך להגדיר תאריכי טיול."]);
  });
});

describe("required daily amount (gap = 0)", () => {
  test("spending it every remaining day lands exactly on the budget", () => {
    for (const budget of [30000, 26000, 24000, 23500]) {
      const o = computeOutlook({ expenses, start, end, today, budget });
      const rest = o.pace.daysLeft - 1;
      // today counts as max(todaySpent, X); the days after at X each
      const finish = o.pace.totalSpent - o.todaySpent + Math.max(o.todaySpent, o.requiredPerDay) + o.requiredPerDay * rest;
      expect(finish).toBeCloseTo(budget, 6);
    }
  });
});
