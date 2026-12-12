// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { coverPathFor, coverRefreshDelayMs, coverResize, isCoverPath, pickHeroSource } from "./trip-cover";
import { removeCover, setCover } from "./trip-cover-steps";

const TRIP = "11111111-1111-4111-8111-111111111111";

describe("cover path", () => {
  test("{trip}/cover/{id}.jpg, accepted only in that shape", () => {
    const p = coverPathFor(TRIP, "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee");
    expect(p).toBe(`${TRIP}/cover/aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee.jpg`);
    expect(isCoverPath(p, TRIP)).toBe(true);
    expect(isCoverPath(p, "22222222-2222-4222-8222-222222222222")).toBe(false);
    expect(isCoverPath(`staging/${TRIP}/x/y`)).toBe(false);
    expect(isCoverPath(`${TRIP}/cover/a/b.jpg`)).toBe(false);
    expect(isCoverPath(`not-a-uuid/cover/a.jpg`)).toBe(false);
    expect(isCoverPath(null)).toBe(false);
  });
});

describe("resize", () => {
  test("wide photo → 1600 wide, ratio kept", () => {
    expect(coverResize(4032, 3024)).toEqual({ width: 1600, height: 1200, scaled: true });
  });
  test("portrait 3024×4032 → 1600×2133", () => {
    expect(coverResize(3024, 4032)).toEqual({ width: 1600, height: 2133, scaled: true });
  });
  test("never enlarged", () => {
    expect(coverResize(1200, 800)).toEqual({ width: 1200, height: 800, scaled: false });
    expect(coverResize(1600, 900)).toEqual({ width: 1600, height: 900, scaled: false });
  });
  test("extreme ratios stay ≥ 1px", () => {
    expect(coverResize(100000, 10)).toEqual({ width: 1600, height: 1, scaled: true });
    expect(coverResize(0, 0)).toEqual({ width: 1, height: 1, scaled: false });
  });
  test("custom max", () => {
    expect(coverResize(2000, 1000, 1000)).toEqual({ width: 1000, height: 500, scaled: true });
  });
});

describe("hero source", () => {
  const google = { recId: "r1", url: "https://g/1.jpg" };
  test("uploaded cover first (shared), even while its URL is still being signed", () => {
    expect(pickHeroSource({ coverPath: "p", coverUrl: "https://s/1", coverFailed: false, google })).toEqual({ kind: "cover", url: "https://s/1" });
    expect(pickHeroSource({ coverPath: "p", coverUrl: null, coverFailed: false, google })).toEqual({ kind: "cover", url: null });
  });
  test("cover that cannot load → Google pick", () => {
    expect(pickHeroSource({ coverPath: "p", coverUrl: null, coverFailed: true, google })).toEqual({ kind: "google", url: "https://g/1.jpg", recId: "r1" });
  });
  test("no cover → Google pick → theme", () => {
    expect(pickHeroSource({ coverPath: null, coverUrl: null, coverFailed: false, google }).kind).toBe("google");
    expect(pickHeroSource({ coverPath: null, coverUrl: null, coverFailed: false, google: null })).toEqual({ kind: "theme", url: null });
  });
  test("refresh a minute before expiry", () => {
    expect(coverRefreshDelayMs(3600)).toBe(3540000);
    expect(coverRefreshDelayMs(30)).toBe(10000);
  });
});

function fakeApi({ current = null, failSet = false } = {}) {
  const log = [];
  let stored = current;
  const timers = [];
  return {
    log,
    timers,
    get stored() { return stored; },
    api: {
      upload: async (p) => { log.push(["upload", p]); },
      remove: async (p) => { log.push(["remove", p]); },
      setPath: async (next) => {
        log.push(["setPath", next]);
        if (failSet) throw new Error("rls");
        const before = stored;
        stored = next;
        return { undo: async () => { log.push(["setPath(undo)", before]); stored = before; } };
      },
      readPath: async () => stored,
      later: (fn, ms) => timers.push({ fn, ms }),
    },
    flush: async () => { for (const t of timers.splice(0)) t.fn(); await new Promise((r) => setTimeout(r, 0)); },
  };
}

describe("set / remove with undo", () => {
  const blob = new Blob(["x"], { type: "image/jpeg" });

  test("upload → path; old file deleted only after the window", async () => {
    const f = fakeApi({ current: "old" });
    await setCover(f.api, { prevPath: "old", newPath: "new", blob, undoMs: 6000 });
    expect(f.log).toEqual([["upload", "new"], ["setPath", "new"]]);
    expect(f.timers[0].ms).toBe(6000);
    await f.flush();
    expect(f.log.at(-1)).toEqual(["remove", "old"]);
  });

  test("update fails → new file removed, nothing else", async () => {
    const f = fakeApi({ current: "old", failSet: true });
    await expect(setCover(f.api, { prevPath: "old", newPath: "new", blob, undoMs: 6000 })).rejects.toThrow("rls");
    expect(f.log).toEqual([["upload", "new"], ["setPath", "new"], ["remove", "new"]]);
    expect(f.timers.length).toBe(0);
  });

  test("undo an upload: old path back, new file removed, old file kept", async () => {
    const f = fakeApi({ current: "old" });
    const c = await setCover(f.api, { prevPath: "old", newPath: "new", blob, undoMs: 6000 });
    await c.undo();
    await f.flush();
    expect(f.stored).toBe("old");
    expect(f.log.slice(2)).toEqual([["setPath(undo)", "old"], ["remove", "new"]]);
  });

  test("remove: path cleared, file deleted after the window; undo inside it keeps the file", async () => {
    const f = fakeApi({ current: "old" });
    const c = await removeCover(f.api, { prevPath: "old", undoMs: 6000 });
    expect(f.stored).toBe(null);
    await c.undo();
    await f.flush();
    expect(f.stored).toBe("old");
    expect(f.log.some((l) => l[0] === "remove")).toBe(false);

    const g = fakeApi({ current: "old" });
    await removeCover(g.api, { prevPath: "old", undoMs: 6000 });
    await g.flush();
    expect(g.log.at(-1)).toEqual(["remove", "old"]);
  });

  test("late delete skipped when the trip points at the file again; undo after the window refused", async () => {
    const f = fakeApi({ current: "old" });
    const c = await removeCover(f.api, { prevPath: "old", undoMs: 6000 });
    await f.api.setPath("old"); // someone set it back meanwhile
    await f.flush();
    expect(f.log.some((l) => l[0] === "remove")).toBe(false);
    await expect(c.undo()).rejects.toThrow("זמן הביטול עבר");
  });
});
