// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { dayMapPlan } from "./day-map-plan";
import { todayStopStates } from "./today-stops";

const e = (id: string, time_of_day: string | null = null, loc = true) => ({ id, time_of_day, loc });
const plan = (list: ReturnType<typeof e>[], now: string | null) => {
  const withOrder = list.map((x, i) => ({ ...x, display_order: i }));
  return dayMapPlan(
    withOrder,
    withOrder.filter((x) => x.loc).map((x) => x.id),
    now ? todayStopStates(withOrder, now, (x) => x.loc) : null,
  );
};

describe("dayMapPlan", () => {
  const day = [e("a", "09:00"), e("b", "11:00"), e("note", "11:30", false), e("c", "13:00"), e("d", "18:00")];

  test("another day: every stop joined in order, all equal", () => {
    const p = plan(day, null);
    expect(p.line).toEqual(["a", "b", "c", "d"]);
    expect(p.focus).toEqual(p.line);
    expect(p.strongLegs).toBe(0);
    expect(new Set(Object.values(p.roles))).toEqual(new Set(["plain"]));
  });

  test("today without times behaves like another day", () => {
    const p = plan([e("a"), e("b")], "12:00");
    expect(p.line).toEqual(["a", "b"]);
    expect(p.roles).toEqual({ a: "plain", b: "plain" });
  });

  test("midday: past stops are off the line; the first leg is emphasized", () => {
    const p = plan(day, "12:00");
    expect(p.roles).toEqual({ a: "past", b: "now", c: "next", d: "ahead" });
    expect(p.line).toEqual(["b", "c", "d"]);
    expect(p.focus).toEqual(["b", "c", "d"]);
    expect(p.strongLegs).toBe(1);
  });

  test("before the first stop: the line starts at the next one, nothing emphasized", () => {
    const p = plan(day, "07:00");
    expect(p.line).toEqual(["a", "b", "c", "d"]);
    expect(p.roles.a).toBe("next");
    expect(p.strongLegs).toBe(0);
  });

  test("after the last stop: only the current one, the rest past", () => {
    const p = plan(day, "22:00");
    expect(p.line).toEqual(["d"]);
    expect(p.focus).toEqual(["d"]);
    expect(p.isLast).toBe(true);
    expect(plan(day, "12:00").isLast).toBe(false);
    expect(p.roles).toEqual({ a: "past", b: "past", c: "past", d: "now" });
  });

  test("untimed stops: before the current one past, between current and next on the emphasized part", () => {
    const p = plan([e("x"), e("a", "09:00"), e("y"), e("b", "12:00"), e("z")], "10:00");
    expect(p.roles).toEqual({ x: "past", a: "now", y: "ahead", b: "next", z: "ahead" });
    expect(p.line).toEqual(["a", "y", "b", "z"]);
    expect(p.strongLegs).toBe(2);
  });

  test("times out of itinerary order: a later timed stop stays ahead even before the current one", () => {
    const p = plan([e("dinner", "19:00"), e("a", "09:00"), e("b", "12:00")], "12:30");
    expect(p.roles).toEqual({ dinner: "next", a: "past", b: "now" });
    expect(p.line).toEqual(["b", "dinner"]);
    expect(p.strongLegs).toBe(1);
  });

  test("a current stop the map cannot draw: the line is what is ahead", () => {
    const list = [e("a", "09:00"), e("link", "11:00"), e("c", "13:00"), e("d", "15:00")].map((x, i) => ({ ...x, display_order: i }));
    const p = dayMapPlan(list, ["a", "c", "d"], todayStopStates(list, "12:00"));
    expect(p.line).toEqual(["c", "d"]);
    expect(p.strongLegs).toBe(0);
    expect(p.roles.a).toBe("past");
  });

  test("nothing located", () => {
    expect(plan([e("n", "10:00", false)], "12:00")).toEqual({ roles: {}, line: [], strongLegs: 0, focus: [], isLast: false });
  });
});
