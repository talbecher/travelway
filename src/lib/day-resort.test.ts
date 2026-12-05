// @ts-nocheck -- run with `bun test`; bun:test types are not installed for tsc
import { describe, expect, mock, test, beforeEach } from "bun:test";
import { planResortByTime, type DayOrderEntry } from "./day-insert-order";

const e = (id: string, display_order: number, time: string | null = null, entry_type = "attraction"): DayOrderEntry => ({
  id,
  entry_type,
  time_of_day: time,
  display_order,
});

describe("planResortByTime", () => {
  test("a new time in the middle moves only that stop into place", () => {
    // "x" was appended at the end with 11:00 (e.g. by an applied proposal).
    const day = [e("a", 0, "09:00"), e("b", 1, "12:00"), e("c", 2, "18:00"), e("x", 3, "11:00")];
    const plan = planResortByTime(day);
    expect(plan.order).toEqual(["a", "x", "b", "c"]);
    expect(plan.moved).toEqual(["x", "b", "c"]);
    // Written from the end backwards.
    expect(plan.updates).toEqual([
      { id: "c", display_order: 3 },
      { id: "b", display_order: 2 },
      { id: "x", display_order: 1 },
    ]);
  });

  test("untimed stops keep their slots", () => {
    const day = [e("n1", 0), e("b", 1, "14:00"), e("n2", 2), e("a", 3, "10:00"), e("n3", 4)];
    const plan = planResortByTime(day);
    expect(plan.order).toEqual(["n1", "a", "n2", "b", "n3"]);
    expect(plan.moved).toEqual(["a", "b"]);
    expect(plan.updates.map((u) => u.id).sort()).toEqual(["a", "b"]);
  });

  test("a new untimed stop at the end stays at the end", () => {
    const day = [e("a", 0, "09:00"), e("b", 1, "12:00"), e("new", 2)];
    expect(planResortByTime(day)).toEqual({ order: ["a", "b", "new"], updates: [], moved: [] });
  });

  test("already sorted → no writes, even with gaps or ties in display_order", () => {
    const day = [e("a", 0, "09:00"), e("n", 4), e("b", 4, "12:00"), e("c", 9, "18:00")];
    expect(planResortByTime(day)).toEqual({ order: ["a", "n", "b", "c"], updates: [], moved: [] });
  });

  test("lodging with a time is ordered by its time", () => {
    const day = [
      e("stay", 0, "20:00", "hotel_checkin"),
      e("lunch", 1, "13:00", "food"),
      e("morning", 2, "09:00", "hotel_checkin"),
    ];
    const plan = planResortByTime(day);
    expect(plan.order).toEqual(["morning", "lunch", "stay"]);
    expect(plan.updates).toEqual([
      { id: "stay", display_order: 2 },
      { id: "morning", display_order: 0 },
    ]);
  });

  test("lodging without a time stays where it is", () => {
    const day = [e("b", 0, "15:00"), e("hotel", 1, null, "hotel_checkin"), e("a", 2, "10:00")];
    expect(planResortByTime(day).order).toEqual(["a", "hotel", "b"]);
  });

  test("equal times keep their current order", () => {
    const day = [e("a", 0, "10:00"), e("b", 1, "10:00")];
    expect(planResortByTime(day).updates).toEqual([]);
  });
});

// ── resortDayByTime against a fake Supabase client ─────────────────────────
type Row = { id: string; entry_type: string; time_of_day: string | null; display_order: number; created_at: string };
let rows: Row[] = [];
let writes: { id: string; display_order: number }[] = [];
let failOn: string | null = null;

mock.module("@/integrations/supabase/client", () => ({
  supabase: {
    from: (_t: string) => ({
      select: () => {
        const q = {
          eq: () => q,
          order: () => q,
          then: (res: (v: { data: Row[]; error: null }) => unknown) =>
            Promise.resolve({ data: rows.map((r) => ({ ...r })), error: null }).then(res),
        };
        return q;
      },
      update: (patch: { display_order: number }) => ({
        eq: async (_c: string, id: string) => {
          if (id === failOn) return { error: new Error("write failed") };
          writes.push({ id, display_order: patch.display_order });
          const r = rows.find((x) => x.id === id);
          if (r) r.display_order = patch.display_order;
          return { error: null };
        },
      }),
    }),
  },
}));

const { resortDayByTime } = await import("./day-entry-insert");

const row = (id: string, display_order: number, time: string | null = null): Row => ({
  id,
  entry_type: "attraction",
  time_of_day: time,
  display_order,
  created_at: `2026-01-01T00:00:0${display_order}Z`,
});

describe("resortDayByTime", () => {
  beforeEach(() => {
    writes = [];
    failOn = null;
  });

  test("two proposal stops appended at the end land in their time slots", async () => {
    rows = [row("a", 0, "09:00"), row("note", 1), row("b", 2, "15:00"), row("p1", 3, "17:00"), row("p2", 4, "12:00")];
    const res = await resortDayByTime("day");
    const order = [...rows].sort((x, y) => x.display_order - y.display_order).map((r) => r.id);
    expect(order).toEqual(["a", "note", "p2", "b", "p1"]);
    expect(res.changed).toBe(true);
    expect(res.moved).toEqual(["p2", "b", "p1"]);
    // Writes go from the last position to the first.
    expect(writes.map((w) => w.display_order)).toEqual([4, 3, 2]);
  });

  test("already sorted day → no writes", async () => {
    rows = [row("a", 0, "09:00"), row("n", 1), row("b", 2, "15:00")];
    const res = await resortDayByTime("day");
    expect(res).toEqual({ changed: false, moved: [] });
    expect(writes).toEqual([]);
  });

  test("stops at the first failed write and throws", async () => {
    rows = [row("c", 0, "18:00"), row("b", 1, "12:00"), row("a", 2, "09:00")];
    failOn = "c"; // the first write (position 2)
    await expect(resortDayByTime("day")).rejects.toThrow("write failed");
    expect(writes).toEqual([]);
  });
});
