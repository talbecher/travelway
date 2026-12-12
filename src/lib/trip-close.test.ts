// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { closeSteps, nearbyItem, runAll, visitTimeOf } from "./trip-close";

function fakeApi(failOn = null) {
  const log = [];
  const call = (name) => async (...args) => {
    log.push([name, ...args]);
    if (failOn && failOn(name, args)) throw new Error(`fail ${name}`);
  };
  return {
    log,
    api: {
      markVisited: call("markVisited"),
      restoreStatus: call("restoreStatus"),
      linkStop: call("linkStop"),
      linkExpense: call("linkExpense"),
      create: async (draft) => {
        log.push(["create", draft.name, draft.type]);
        return { id: "new", name: draft.name, status: "visited", visited_at: "now", rating: null, review: null };
      },
      remove: call("remove"),
    },
  };
}

const rec = (over = {}) => ({ id: "r1", name: "Kinkaku-ji", status: "wishlist", visited_at: null, rating: null, review: null, ...over });
const stop = (id, over = {}) => ({ id, day_id: "d", entry_type: "attraction", title: "Kinkaku-ji", linked_recommendation_id: null, ...over });
const item = (over = {}) => ({ key: "k", name: "Kinkaku-ji", rec: null, visited: false, stops: [], expenses: [], date: "2026-11-19", ...over });

describe("✓ with a recommendation", () => {
  test("marks visited on the day, links the unlinked stops; undo reverses", async () => {
    const { log, api } = fakeApi();
    const s = closeSteps(item({ rec: rec(), stops: [stop("s1"), stop("s2", { linked_recommendation_id: "r1" })] }), {}, api);
    const out = await s.write();
    expect(out.id).toBe("r1");
    expect(log).toEqual([
      ["markVisited", { id: "r1", visited_at: visitTimeOf("2026-11-19") }],
      ["linkStop", "s1", "r1"],
    ]);
    log.length = 0;
    await s.undo();
    expect(log).toEqual([
      ["linkStop", "s1", null],
      ["restoreStatus", "r1", { status: "wishlist", visited_at: null }],
    ]);
  });

  test("keeps an existing visit time", async () => {
    const { log, api } = fakeApi();
    await closeSteps(item({ rec: rec({ visited_at: "2026-11-18T09:00:00Z" }) }), {}, api).write();
    expect(log[0]).toEqual(["markVisited", { id: "r1", visited_at: "2026-11-18T09:00:00Z" }]);
  });

  test("a failed link restores the status and rethrows", async () => {
    const { log, api } = fakeApi((n, a) => n === "linkStop" && a[0] === "s2" && a[1] === "r1");
    const s = closeSteps(item({ rec: rec(), stops: [stop("s1"), stop("s2")] }), {}, api);
    await expect(s.write()).rejects.toThrow("fail linkStop");
    expect(log.slice(-2)).toEqual([
      ["linkStop", "s1", null],
      ["restoreStatus", "r1", { status: "wishlist", visited_at: null }],
    ]);
  });

  test("already visited → no steps", () => {
    expect(closeSteps(item({ rec: rec({ status: "visited" }), visited: true }), {}, fakeApi().api)).toBe(null);
  });

  test("nearby wishlist rec", async () => {
    const { log, api } = fakeApi();
    await closeSteps(nearbyItem(rec(), "2026-11-20"), {}, api).write();
    expect(log).toEqual([["markVisited", { id: "r1", visited_at: visitTimeOf("2026-11-20") }]]);
  });
});

describe("✓ without a recommendation", () => {
  test("stop: one new rec from the first stop, the others and expenses linked to it; undo deletes", async () => {
    const { log, api } = fakeApi();
    const s = closeSteps(
      item({ key: "stop:s1", stops: [stop("s1", { entry_type: "food" }), stop("s2")], expenses: [{ id: "e1", expense_date: "2026-11-19", category: "food", location_name: "Kinkaku-ji" }] }),
      { city: "קיוטו" },
      api,
    );
    const out = await s.write();
    expect(out.id).toBe("new");
    expect(log).toEqual([
      ["create", "Kinkaku-ji", "food"],
      ["linkStop", "s1", "new"],
      ["linkStop", "s2", "new"],
      ["linkExpense", "e1", "new"],
    ]);
    log.length = 0;
    await s.undo();
    expect(log).toEqual([
      ["linkExpense", "e1", null],
      ["linkStop", "s2", null],
      ["linkStop", "s1", null],
      ["remove", "new"],
    ]);
  });

  test("expense only: created from the expense, link written on the expense", async () => {
    const { log, api } = fakeApi();
    const s = closeSteps(item({ key: "expense:e1", name: "Nishiki", expenses: [{ id: "e1", expense_date: "2026-11-19", category: "food", location_name: "Nishiki Market, Kyoto" }] }), {}, api);
    await s.write();
    expect(log).toEqual([
      ["create", "Nishiki Market", "food"],
      ["linkExpense", "e1", "new"],
    ]);
  });
});

describe("runAll (whole day)", () => {
  test("stops at the first error; undo reverts the done ones last first", async () => {
    const { log, api } = fakeApi((n, a) => n === "markVisited" && a[0].id === "r2");
    const a = closeSteps(item({ key: "a", rec: rec() }), {}, api);
    const b = closeSteps(item({ key: "b", rec: rec({ id: "r2" }) }), {}, api);
    const c = closeSteps(item({ key: "c", rec: rec({ id: "r3" }) }), {}, api);
    const res = await runAll([a, b, c]);
    expect(res.done).toBe(1);
    expect(res.error).toBeTruthy();
    expect(log.map((l) => l[0])).toEqual(["markVisited", "markVisited"]);
    log.length = 0;
    await res.undo();
    expect(log).toEqual([["restoreStatus", "r1", { status: "wishlist", visited_at: null }]]);
  });
});
