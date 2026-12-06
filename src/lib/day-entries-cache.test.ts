// @ts-nocheck -- run with `bun test`; bun:test types are not installed for tsc
import { describe, expect, test } from "bun:test";
import { QueryClient } from "@tanstack/query-core";
import {
  dayEntriesKey,
  planReorder,
  setDayEntriesOptimistic,
  withEntryPatch,
  withTimeEdit,
} from "./day-entries-cache";
import { planResortByTime } from "./day-insert-order";
import { writeDisplayOrders } from "./day-order-write";

type R = { id: string; entry_type: string; time_of_day: string | null; display_order: number; title?: string };
const r = (id: string, display_order: number, time: string | null = null): R => ({
  id,
  entry_type: "attraction",
  time_of_day: time,
  display_order,
  title: id,
});
const ids = (rows: { id: string }[]) => rows.map((x) => x.id);

describe("planReorder (drag / sort by distance)", () => {
  test("drag: only the rows whose position changed are written, from the end back", () => {
    const day = [r("a", 0), r("b", 1), r("c", 2), r("d", 3), r("e", 4)];
    // Drag "b" after "d".
    const plan = planReorder(day, ["a", "c", "d", "b", "e"]);
    expect(ids(plan.rows)).toEqual(["a", "c", "d", "b", "e"]);
    expect(plan.rows.map((x) => x.display_order)).toEqual([0, 1, 2, 3, 4]);
    expect(plan.updates).toEqual([
      { id: "b", display_order: 3 },
      { id: "d", display_order: 2 },
      { id: "c", display_order: 1 },
    ]);
    expect(plan.moved).toEqual(["c", "d", "b"]);
    // Rows that did not move keep their object (so the list does not re-render them).
    expect(plan.rows[0]).toBe(day[0]);
    expect(plan.rows[4]).toBe(day[4]);
  });

  test("same order → no writes", () => {
    const day = [r("a", 0), r("b", 1)];
    const plan = planReorder(day, ["a", "b"]);
    expect(plan.updates).toEqual([]);
    expect(plan.moved).toEqual([]);
  });

  test("input in any array order; rows missing from the order keep their place after it", () => {
    const day = [r("c", 2), r("a", 0), r("b", 1)];
    const plan = planReorder(day, ["b", "a", "zzz"]);
    expect(ids(plan.rows)).toEqual(["b", "a", "c"]);
    expect(plan.updates.map((u) => u.id).sort()).toEqual(["a", "b"]);
  });

  test("a gap in stored display_order is normalized only where needed", () => {
    const day = [r("a", 0), r("b", 5), r("c", 9)];
    const plan = planReorder(day, ["a", "c", "b"]);
    expect(plan.updates).toEqual([
      { id: "b", display_order: 2 },
      { id: "c", display_order: 1 },
    ]);
  });
});

describe("withTimeEdit (optimistic time save)", () => {
  test("new time sets the time and resorts by time, as planResortByTime does", () => {
    const day = [r("a", 0, "09:00"), r("n", 1), r("b", 2, "12:00"), r("c", 3, "18:00")];
    const next = withTimeEdit(day, "c", "10:00");
    expect(ids(next)).toEqual(["a", "n", "c", "b"]);
    expect(next.find((x) => x.id === "c").time_of_day).toBe("10:00");
    // Same order the server resort computes from the saved times.
    const server = planResortByTime(day.map((x) => (x.id === "c" ? { ...x, time_of_day: "10:00" } : x)));
    expect(ids(next)).toEqual(server.order);
    // display_order follows the new positions.
    expect(next.map((x) => x.display_order)).toEqual([0, 1, 2, 3]);
  });

  test("same minutes (09:00 → 09:00:00) changes only the time", () => {
    const day = [r("b", 0, "12:00"), r("a", 1, "09:00")];
    const next = withTimeEdit(day, "a", "09:00:00");
    expect(ids(next)).toEqual(["b", "a"]);
    expect(next[1].time_of_day).toBe("09:00:00");
  });

  test("removing a time keeps the stop in its slot", () => {
    const day = [r("a", 0, "09:00"), r("b", 1, "12:00")];
    const next = withTimeEdit(day, "a", null);
    expect(ids(next)).toEqual(["a", "b"]);
    expect(next[0].time_of_day).toBe(null);
  });

  test("unknown id → unchanged copy", () => {
    const day = [r("a", 0, "09:00")];
    expect(withTimeEdit(day, "x", "10:00")).toEqual(day);
  });
});

describe("setDayEntriesOptimistic (cache + rollback)", () => {
  const seed = () => {
    const qc = new QueryClient();
    const day = [r("a", 0, "09:00"), r("b", 1, "12:00"), r("c", 2, "18:00")];
    qc.setQueryData(dayEntriesKey("d1"), day);
    return { qc, day };
  };

  test("time edit shows at once; failure rolls back to the exact previous rows", () => {
    const { qc, day } = seed();
    const rollback = setDayEntriesOptimistic(qc, "d1", (rows) => withTimeEdit(rows, "c", "08:00"));
    const shown = qc.getQueryData(dayEntriesKey("d1"));
    expect(ids(shown)).toEqual(["c", "a", "b"]);
    expect(shown[0].time_of_day).toBe("08:00");
    rollback();
    expect(qc.getQueryData(dayEntriesKey("d1"))).toEqual(day);
  });

  test("drag shows the new order at once; failure puts the old order back", () => {
    const { qc, day } = seed();
    const plan = planReorder(day, ["b", "a", "c"]);
    const rollback = setDayEntriesOptimistic(qc, "d1", () => plan.rows);
    expect(ids(qc.getQueryData(dayEntriesKey("d1")))).toEqual(["b", "a", "c"]);
    rollback();
    expect(ids(qc.getQueryData(dayEntriesKey("d1")))).toEqual(["a", "b", "c"]);
  });

  test("undo of a time edit applies the previous time the same way", () => {
    const { qc } = seed();
    setDayEntriesOptimistic(qc, "d1", (rows) => withTimeEdit(rows, "c", "08:00"));
    setDayEntriesOptimistic(qc, "d1", (rows) => withTimeEdit(rows, "c", "18:00"));
    const back = qc.getQueryData(dayEntriesKey("d1"));
    expect(ids(back)).toEqual(["a", "b", "c"]);
    expect(back[2].time_of_day).toBe("18:00");
  });

  test("a link patch shows in the cached stop", () => {
    const { qc } = seed();
    qc.setQueryData(dayEntriesKey("d1"), (rows) => withEntryPatch(rows, "b", { title: "שונה" }));
    expect(qc.getQueryData(dayEntriesKey("d1"))[1].title).toBe("שונה");
  });

  test("day not cached → nothing set, rollback is a no-op", () => {
    const qc = new QueryClient();
    const rollback = setDayEntriesOptimistic(qc, "none", () => [r("x", 0)]);
    expect(qc.getQueryData(dayEntriesKey("none"))).toBeUndefined();
    rollback();
    expect(qc.getQueryData(dayEntriesKey("none"))).toBeUndefined();
  });

  test("an in-flight fetch is cancelled and does not overwrite the optimistic rows", async () => {
    const qc = new QueryClient();
    const key = dayEntriesKey("d2");
    qc.setQueryData(key, [r("a", 0), r("b", 1)]);
    let resolveFetch;
    const fetching = qc.fetchQuery({
      queryKey: key,
      staleTime: 0,
      queryFn: () => new Promise((res) => { resolveFetch = res; }),
    }).catch(() => {});
    const plan = planReorder(qc.getQueryData(key), ["b", "a"]);
    setDayEntriesOptimistic(qc, "d2", () => plan.rows);
    resolveFetch?.([r("a", 0), r("b", 1)]);
    await fetching;
    await new Promise((res) => setTimeout(res, 0));
    expect(ids(qc.getQueryData(key))).toEqual(["b", "a"]);
  });
});

describe("writeDisplayOrders (shared write path)", () => {
  const fake = (failOn: string | null = null) => {
    const writes: { id: string; display_order: number }[] = [];
    const client = {
      from: () => ({
        update: (patch: { display_order: number }) => ({
          eq: async (_c: string, id: string) => {
            if (id === failOn) return { error: { message: "write failed" } };
            writes.push({ id, display_order: patch.display_order });
            return { error: null };
          },
        }),
      }),
    };
    return { client, writes };
  };

  test("writes from the last position back", async () => {
    const { client, writes } = fake();
    await writeDisplayOrders(
      [
        { id: "c", display_order: 1 },
        { id: "b", display_order: 3 },
        { id: "d", display_order: 2 },
      ],
      client,
    );
    expect(writes.map((w) => w.display_order)).toEqual([3, 2, 1]);
  });

  test("checks {error} on every write and stops at the first one", async () => {
    const { client, writes } = fake("d");
    await expect(
      writeDisplayOrders(
        [
          { id: "b", display_order: 3 },
          { id: "d", display_order: 2 },
          { id: "c", display_order: 1 },
        ],
        client,
      ),
    ).rejects.toEqual({ message: "write failed" });
    expect(writes).toEqual([{ id: "b", display_order: 3 }]);
  });

  test("nothing moved → no writes", async () => {
    const { client, writes } = fake();
    await writeDisplayOrders(planReorder([r("a", 0), r("b", 1)], ["a", "b"]).updates, client);
    expect(writes).toEqual([]);
  });
});
