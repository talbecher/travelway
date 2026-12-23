// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { createLiveWatch } from "./use-live-position";

function setup() {
  const active = new Map();
  let nextId = 0;
  let visible = true;
  const log = [];
  const cbs = [];
  const watch = createLiveWatch({
    geo: {
      watchPosition: (ok, err) => { const id = nextId++; active.set(id, { ok, err }); cbs.push({ ok, err }); return id; },
      clearWatch: (id) => active.delete(id),
    },
    visible: () => visible,
    onPosition: (p) => log.push(p),
    onFailure: (k) => log.push(k),
  });
  const at = (latitude, accuracy = 10) => ({ coords: { latitude, longitude: 139, accuracy } });
  return { watch, active, log, cbs, at, show: (v) => { visible = v; watch.sync(); } };
}

describe("createLiveWatch", () => {
  test("nothing runs before start; visibility changes alone never start it", () => {
    const s = setup();
    s.show(false);
    s.show(true);
    expect(s.cbs.length).toBe(0);
  });

  test("one watch at a time, reporting every position", () => {
    const s = setup();
    s.watch.start();
    s.watch.start();
    expect(s.active.size).toBe(1);
    s.cbs[0].ok(s.at(35));
    s.cbs[0].ok(s.at(36, NaN));
    expect(s.log).toEqual([{ lat: 35, lng: 139, accuracy: 10 }, { lat: 36, lng: 139, accuracy: null }]);
  });

  test("stops in the background, resumes when visible, ignores late answers", () => {
    const s = setup();
    s.watch.start();
    s.show(false);
    expect(s.active.size).toBe(0);
    s.cbs[0].ok(s.at(35));
    expect(s.log).toEqual([]);
    s.show(true);
    expect(s.active.size).toBe(1);
    s.cbs[1].ok(s.at(36));
    expect(s.log.length).toBe(1);
  });

  test("started while hidden: waits for the app to be visible", () => {
    const s = setup();
    s.show(false);
    s.watch.start();
    expect(s.active.size).toBe(0);
    s.show(true);
    expect(s.active.size).toBe(1);
  });

  test("stop (map closed) ends it for good", () => {
    const s = setup();
    s.watch.start();
    s.watch.stop();
    s.show(false);
    s.show(true);
    s.cbs[0].err({ code: 2 });
    expect(s.active.size).toBe(0);
    expect(s.log).toEqual([]);
  });

  test("denied ends the watch until the next start; unavailable and timeout keep it", () => {
    const s = setup();
    s.watch.start();
    s.cbs[0].err({ code: 3 });
    s.cbs[0].err({ code: 2 });
    expect(s.active.size).toBe(1);
    s.cbs[0].err({ code: 1 });
    expect(s.log).toEqual(["unavailable", "unavailable", "denied"]);
    expect(s.active.size).toBe(0);
    s.show(true);
    expect(s.active.size).toBe(0);
    s.watch.start();
    expect(s.active.size).toBe(1);
  });

  test("a denial answered synchronously leaves no watch behind", () => {
    const cleared = [];
    const failures = [];
    const w = createLiveWatch({
      geo: { watchPosition: (_ok, err) => { err({ code: 1 }); return 7; }, clearWatch: (id) => cleared.push(id) },
      visible: () => true,
      onPosition: () => {},
      onFailure: (k) => failures.push(k),
    });
    w.start();
    expect(cleared).toEqual([7]);
    expect(failures).toEqual(["denied"]);
  });

  test("a geolocation API that throws is reported and can be retried", () => {
    const failures = [];
    const w = createLiveWatch({
      geo: { watchPosition: () => { throw new Error("x"); }, clearWatch: () => {} },
      visible: () => true,
      onPosition: () => {},
      onFailure: (k) => failures.push(k),
    });
    w.start();
    w.start();
    expect(failures).toEqual(["unavailable", "unavailable"]);
  });
});
