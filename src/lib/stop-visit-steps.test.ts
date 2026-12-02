// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { stopVisitSteps } from "./stop-visit-steps";

function fakeApi(fail = {}) {
  const log = [];
  const api = {
    markVisited: async (r) => { log.push(["markVisited", r.id]); },
    restoreStatus: async (id, prev) => { log.push(["restore", id, prev.status, prev.visited_at]); },
    link: async (entryId, recId) => { log.push(["link", entryId, recId]); if (fail.link && recId) throw new Error("link failed"); },
    create: async (draft) => { log.push(["create", draft.name]); return { id: "new", name: draft.name, status: "visited", visited_at: "t", rating: null, review: null }; },
    remove: async (id) => { log.push(["remove", id]); },
  };
  return { api, log };
}
const rec = { id: "r1", name: "Eikando", status: "wishlist", visited_at: null, rating: null, review: null };
const draft = { name: "Fushimi", type: "attraction", address: null, city: null, latitude: null, longitude: null, google_maps_url: null, photo_url: null };

describe("stopVisitSteps", () => {
  test("matched: mark visited then link; undo unlinks then restores", async () => {
    const { api, log } = fakeApi();
    const s = stopVisitSteps("e3", { kind: "matched", rec, visited: false }, api);
    expect(s.key).toBe("stop:e3");
    const out = await s.write();
    expect(out).toEqual({ ...rec, status: "visited" });
    await s.undo(out);
    expect(log).toEqual([["markVisited", "r1"], ["link", "e3", "r1"], ["link", "e3", null], ["restore", "r1", "wishlist", null]]);
  });

  test("matched: failed link restores the status and rethrows", async () => {
    const { api, log } = fakeApi({ link: true });
    await expect(stopVisitSteps("e3", { kind: "matched", rec, visited: false }, api).write()).rejects.toThrow("link failed");
    expect(log).toEqual([["markVisited", "r1"], ["link", "e3", "r1"], ["restore", "r1", "wishlist", null]]);
  });

  test("create: insert then link; undo unlinks then deletes", async () => {
    const { api, log } = fakeApi();
    const s = stopVisitSteps("e2", { kind: "create", draft, visited: false }, api);
    const out = await s.write();
    expect(out.id).toBe("new");
    await s.undo(out);
    expect(log).toEqual([["create", "Fushimi"], ["link", "e2", "new"], ["link", "e2", null], ["remove", "new"]]);
  });

  test("create: failed link deletes the new row and rethrows", async () => {
    const { api, log } = fakeApi({ link: true });
    await expect(stopVisitSteps("e2", { kind: "create", draft, visited: false }, api).write()).rejects.toThrow();
    expect(log).toEqual([["create", "Fushimi"], ["link", "e2", "new"], ["remove", "new"]]);
  });

  test("linked, already visited and none have no steps", () => {
    const { api } = fakeApi();
    expect(stopVisitSteps("e", { kind: "linked", rec, visited: false }, api)).toBeNull();
    expect(stopVisitSteps("e", { kind: "matched", rec, visited: true }, api)).toBeNull();
    expect(stopVisitSteps("e", { kind: "none" }, api)).toBeNull();
  });
});
