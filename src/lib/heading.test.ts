// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { readHeading, stepHeading, turnBetween } from "./heading";

const abs = (alpha, beta = 0, gamma = 0) => ({ absolute: true, alpha, beta, gamma });
const near = (got, want) => {
  expect(typeof got).toBe("number");
  expect(Math.abs(turnBetween(want, got))).toBeLessThan(0.01);
};

describe("readHeading: absolute orientation (Android)", () => {
  test("flat: alpha counts counter-clockwise, the heading clockwise", () => {
    near(readHeading(abs(0), 0), 0);
    near(readHeading(abs(270), 0), 90);
    near(readHeading(abs(90), 0), 270);
  });

  test("tilting the phone up, to upright and past it, keeps the direction", () => {
    for (const beta of [0, 30, 60, 89, 90, 91, 110]) near(readHeading(abs(270, beta), 0), 90);
  });

  test("screen rotation: the same flat device, read in landscape", () => {
    near(readHeading(abs(0), 90), 90);
    near(readHeading(abs(0), 180), 180);
    near(readHeading(abs(0), 270), 270);
  });

  test("held in landscape facing north (either side), tilted toward the user", () => {
    // Turned 90° counter-clockwise: device top points west (alpha 90), right edge raised (gamma < 0).
    for (const tilt of [0, 30, 60]) near(readHeading(abs(90, 0, -tilt), 90), 0);
    // Turned 90° clockwise: device top points east (alpha 270), left edge raised.
    for (const tilt of [0, 30, 60]) near(readHeading(abs(270, 0, tilt), 270), 0);
  });

  test("a relative reading is never a direction", () => {
    expect(readHeading({ absolute: false, alpha: 90, beta: 0, gamma: 0 }, 0)).toBeNull();
    expect(readHeading({ alpha: 90, beta: 0, gamma: 0 }, 0)).toBeNull();
  });

  test("a compass without values is lost; a tilt with no clear ahead is ignored", () => {
    expect(readHeading({ absolute: true, alpha: null, beta: null, gamma: null }, 0)).toBe("lost");
    expect(readHeading(abs(0, 135), 0)).toBeNull();
  });
});

describe("readHeading: iOS compass", () => {
  test("uses webkitCompassHeading even though the event is not absolute, plus the screen angle", () => {
    const e = { absolute: false, alpha: 12, beta: 0, gamma: 0, webkitCompassHeading: 300, webkitCompassAccuracy: 10 };
    near(readHeading(e, 0), 300);
    near(readHeading(e, 90), 30);
    near(readHeading(e, 270), 210);
  });

  test("an invalid compass is lost", () => {
    expect(readHeading({ webkitCompassHeading: 100, webkitCompassAccuracy: -1 }, 0)).toBe("lost");
    expect(readHeading({ webkitCompassHeading: -1 }, 0)).toBe("lost");
    expect(readHeading({ webkitCompassHeading: NaN }, 0)).toBe("lost");
  });
});

describe("smoothing", () => {
  test("turns the short way across north", () => {
    expect(turnBetween(350, 10)).toBe(20);
    expect(turnBetween(10, 350)).toBe(-20);
    const s = stepHeading(350, 10, 60);
    expect(s > 350 || s < 10).toBe(true);
  });

  test("lands exactly on the target", () => {
    let h = 0;
    for (let i = 0; i < 100; i++) h = stepHeading(h, 170, 16);
    expect(h).toBe(170);
  });
});
