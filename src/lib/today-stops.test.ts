// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { isNavigable as isNavigableEntry } from "./stop-kind";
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

describe("todayCardPlan with navigable stops only (isNav)", () => {
  // `loc` marks an entry as navigable; everything else is a note / journey / place without a location.
  const p = (id: string, display_order: number, time_of_day: string | null = null, loc = false) => ({
    id, display_order, time_of_day, loc,
  });
  const isNav = (x: { loc: boolean }) => x.loc;
  const ids = (rows: { entry: { id: string } }[]) => rows.map((r) => r.entry.id);
  const plan = (list: ReturnType<typeof p>[], now: string) => todayCardPlan(list, now, isNav);

  test("1. a timed note before a located stop: the stop is next, the note is a side line", () => {
    const out = plan([p("note", 0, "10:00"), p("temple", 1, "11:00", true)], "09:00");
    expect(ids(out.rows)).toEqual(["temple"]);
    expect(out.rows[0].next).toBe(true);
    expect(out.asides.map((a) => a.entry.id)).toEqual(["note"]);
  });

  test("2. a transport without a location between two stops is never a row", () => {
    const out = plan([p("a", 0, "09:00", true), p("train", 1, "10:00"), p("b", 2, "12:00", true)], "09:30");
    expect(ids(out.rows)).toEqual(["a", "b"]);
    expect(out.next).toBe(2);
    expect(out.asides.map((a) => a.entry.id)).toEqual(["train"]);
  });

  test("3. a transport with a location is an ordinary stop", () => {
    const out = plan([p("a", 0, "09:00", true), p("train", 1, "10:00", true), p("b", 2, "12:00", true)], "09:30");
    expect(ids(out.rows)).toEqual(["a", "train"]);
    expect(out.asides).toEqual([]);
  });

  test("4. no navigable times: the first three located stops, notes aside", () => {
    const out = plan(
      [p("n1", 0), p("a", 1, null, true), p("b", 2, null, true), p("n2", 3, "08:00"), p("c", 4, null, true), p("d", 5, null, true)],
      "10:00",
    );
    expect(ids(out.rows)).toEqual(["a", "b", "c"]);
    expect(out.remainingAfter).toBe(1);
    expect(out.asides.map((a) => a.entry.id)).toEqual(["n1", "n2"]);
  });

  test("5. a day of notes only: no next, no navigation anchor, notes are shown", () => {
    const out = plan([p("n1", 0, "09:00"), p("n2", 1), p("n3", 2, "14:00")], "10:00");
    expect(out.rows).toEqual([]);
    expect(out.reached).toBeNull();
    expect(out.next).toBeNull();
    expect(out.remainingAfter).toBe(0);
    expect(out.asides.map((a) => a.entry.id)).toEqual(["n1", "n2", "n3"]);
  });

  test("6. a legacy place without a location is not chosen, but stays in the full list", () => {
    const list = [p("old", 0, "09:00"), p("b", 1, "12:00", true)];
    const out = plan(list, "08:00");
    expect(ids(out.rows)).toEqual(["b"]);
    expect(out.asides.map((a) => a.entry.id)).toEqual(["old"]);
    expect(todayStopsTimeline(list, "08:00").map((s) => s.entry.id)).toEqual(["old", "b"]);
  });

  test("7. a stop that gets its location from a linked recommendation counts as navigable", () => {
    const linked = { id: "cafe", display_order: 0, time_of_day: "09:00", linked_location: { latitude: 35.6, longitude: 139.7 } };
    const out = todayCardPlan([linked, p("n", 1, "08:30")], "08:00", isNavigableEntry);
    expect(ids(out.rows)).toEqual(["cafe"]);
    expect(out.asides.map((a) => a.entry.id)).toEqual(["n"]);
  });

  test("8. same time for a note and a stop: the stop is next, the note is aside", () => {
    const out = plan([p("note", 0, "12:00"), p("lunch", 1, "12:00", true)], "11:00");
    expect(ids(out.rows)).toEqual(["lunch"]);
    expect(out.asides.map((a) => a.entry.id)).toEqual(["note"]);
  });

  test("9. a saved Maps link without coordinates is navigable", () => {
    const linkOnly = { id: "x", display_order: 0, time_of_day: "09:00", google_maps_url: "https://maps.app.goo.gl/abc" };
    const out = todayCardPlan([linkOnly, p("n", 1, "08:30")], "08:00", isNavigableEntry);
    expect(ids(out.rows)).toEqual(["x"]);
    expect(out.asides.map((a) => a.entry.id)).toEqual(["n"]);
  });

  test("side lines are limited to the window around the shown stops and capped", () => {
    const list = [
      p("early", 0, "07:00"), p("a", 1, "09:00", true), p("n1", 2, "10:00"), p("n2", 3), p("n3", 4, "10:30"),
      p("n4", 5, "10:45"), p("b", 6, "11:00", true), p("late", 7, "15:00"),
    ];
    const out = plan(list, "09:30");
    expect(ids(out.rows)).toEqual(["a", "b"]);
    expect(out.asides.map((a) => a.entry.id)).toEqual(["n1", "n2", "n3"]);
    expect(out.asidesMore).toBe(1);
  });

  test("without isNav every entry is a stop (previous behaviour)", () => {
    const out = todayCardPlan([p("a", 0, "09:00"), p("b", 1, "12:00")], "10:00");
    expect(ids(out.rows)).toEqual(["a", "b"]);
    expect(out.asides).toEqual([]);
  });
});
