// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { remainingStopsLabel, todayCardPlan, todayCurrentStopId, todayStopsTimeline } from "./today-stops";

const e = (id: string, display_order: number, time_of_day: string | null = null) => ({
  id,
  display_order,
  time_of_day,
});

describe("todayStopsTimeline", () => {
  test("keeps itinerary order (display_order), not time order", () => {
    const out = todayStopsTimeline([e("c", 3, "08:00"), e("a", 1, "12:00"), e("b", 2)], "07:00");
    expect(out.map((s) => s.entry.id)).toEqual(["a", "b", "c"]);
    expect(out.map((s) => s.position)).toEqual([0, 1, 2]);
  });

  test("ties on display_order keep the loaded order", () => {
    const out = todayStopsTimeline([e("x", 1), e("y", 1), e("z", 0)], "10:00");
    expect(out.map((s) => s.entry.id)).toEqual(["z", "x", "y"]);
  });

  test("past stops stay in the list and are marked; the current one is not past", () => {
    const out = todayStopsTimeline(
      [e("breakfast", 0, "08:00"), e("temple", 1, "10:00"), e("note", 2), e("lunch", 3, "13:00")],
      "11:30",
    );
    expect(out.map((s) => [s.entry.id, s.past])).toEqual([
      ["breakfast", true],
      ["temple", false],
      ["note", false],
      ["lunch", false],
    ]);
  });

  test("a stop whose time equals now is current; later in the evening everything before is past", () => {
    expect(
      todayStopsTimeline([e("a", 0, "09:00"), e("b", 1, "10:00:00")], "10:00").map((s) => s.past),
    ).toEqual([true, false]);
    expect(
      todayStopsTimeline([e("a", 0, "09:00"), e("b", 1, "10:00")], "23:59").map((s) => s.past),
    ).toEqual([true, false]);
  });

  test("nothing past before the first time; untimed stops never past", () => {
    expect(todayStopsTimeline([e("a", 0, "09:00"), e("b", 1)], "06:00").map((s) => s.past)).toEqual(
      [false, false],
    );
    expect(todayStopsTimeline([e("a", 0), e("b", 1)], "23:00").map((s) => s.past)).toEqual([
      false,
      false,
    ]);
  });

  test("display order independent of time: a late-ordered early stop is still past", () => {
    const out = todayStopsTimeline(
      [e("dinner", 0, "19:00"), e("museum", 1, "09:00"), e("cafe", 2, "11:00")],
      "12:00",
    );
    expect(out.map((s) => [s.entry.id, s.past])).toEqual([
      ["dinner", false],
      ["museum", true],
      ["cafe", false],
    ]);
  });
});

describe("todayCardPlan (home card rows + 'ועוד N')", () => {
  const ids = (rows: { entry: { id: string } }[]) => rows.map((r) => r.entry.id);

  test("counts only what follows the next activity, not passed stops", () => {
    // 14 stops; 12 (11:00) reached, 13 (12:00) next; 18 after it.
    const list = Array.from({ length: 31 }, (_, i) => e(`s${i + 1}`, i, `${String(i).padStart(2, "0")}:00`));
    const plan = todayCardPlan(list, "11:30");
    expect(ids(plan.rows)).toEqual(["s12", "s13"]);
    expect(plan.rows[1].next).toBe(true);
    expect(plan.remainingAfter).toBe(18);
  });

  test("untimed stops after the next activity are counted", () => {
    const plan = todayCardPlan([e("a", 0, "09:00"), e("b", 1, "12:00"), e("c", 2), e("d", 3)], "10:00");
    expect(ids(plan.rows)).toEqual(["a", "b"]);
    expect(plan.remainingAfter).toBe(2);
  });

  test("untimed stops before the next activity are not counted", () => {
    const plan = todayCardPlan([e("x", 0), e("a", 1, "09:00"), e("y", 2), e("b", 3, "12:00"), e("c", 4)], "10:00");
    expect(plan.remainingAfter).toBe(1);
  });

  test("no next activity: counts after the last shown stop", () => {
    const plan = todayCardPlan([e("a", 0, "09:00"), e("b", 1, "10:00"), e("c", 2), e("d", 3)], "22:00");
    expect(ids(plan.rows)).toEqual(["b"]);
    expect(plan.rows[0].label).toBe("הפעילות האחרונה בתכנון");
    expect(plan.next).toBeNull();
    expect(plan.remainingAfter).toBe(2);
  });

  test("all stops passed: nothing remains", () => {
    const plan = todayCardPlan([e("a", 0, "09:00"), e("b", 1, "10:00")], "23:00");
    expect(ids(plan.rows)).toEqual(["b"]);
    expect(plan.remainingAfter).toBe(0);
    expect(remainingStopsLabel(plan.remainingAfter)).toBeNull();
  });

  test("before the first stop: next only, the rest after it", () => {
    const plan = todayCardPlan([e("a", 0, "09:00"), e("b", 1, "10:00"), e("c", 2)], "06:00");
    expect(ids(plan.rows)).toEqual(["a"]);
    expect(plan.rows[0].label).toBe("מתחילים ב…");
    expect(plan.remainingAfter).toBe(2);
  });

  test("no times at all: first three, the rest counted", () => {
    const plan = todayCardPlan([e("a", 0), e("b", 1), e("c", 2), e("d", 3), e("f", 4)], "10:00");
    expect(ids(plan.rows)).toEqual(["a", "b", "c"]);
    expect(plan.remainingAfter).toBe(2);
  });

  test("a shown reached stop placed after the next one is not counted again", () => {
    // Itinerary order out of time order: b (12:00) before a (09:00).
    const plan = todayCardPlan([e("b", 0, "12:00"), e("a", 1, "09:00"), e("c", 2)], "10:00");
    expect(ids(plan.rows)).toEqual(["a", "b"]);
    expect(plan.remainingAfter).toBe(1);
  });

  test("label text", () => {
    expect(remainingStopsLabel(0)).toBeNull();
    expect(remainingStopsLabel(1)).toBe("ועוד תחנה אחת בהמשך היום");
    expect(remainingStopsLabel(4)).toBe("ועוד 4 תחנות בהמשך היום");
  });
});

describe("todayCurrentStopId (day screen scroll target)", () => {
  const list = [e("x", 0), e("a", 1, "09:00"), e("b", 2, "12:00"), e("c", 3, "15:00"), e("z", 4)];
  test("before the first timed stop: none", () => {
    expect(todayCurrentStopId(list, "08:59")).toBeNull();
  });
  test("between stops: the latest one whose time came", () => {
    expect(todayCurrentStopId(list, "12:00")).toBe("b");
    expect(todayCurrentStopId(list, "14:59")).toBe("b");
  });
  test("after the last: the last timed stop", () => {
    expect(todayCurrentStopId(list, "23:00")).toBe("c");
  });
  test("no times: none", () => {
    expect(todayCurrentStopId([e("a", 0), e("b", 1)], "12:00")).toBeNull();
  });
  test("matches the home card's current row", () => {
    expect(todayCardPlan(list, "13:00").rows[0].entry.id).toBe(todayCurrentStopId(list, "13:00"));
  });
});
