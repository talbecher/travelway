// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import {
  PENDING_JOIN_KEY, PENDING_JOIN_TTL_MS, clearPendingJoin, isValidJoinToken, parsePendingJoin,
  readPendingJoin, savePendingJoin, serializePendingJoin,
} from "./pending-join";
import { isGateExemptPath, isJoinPath, isPublicLegalPath } from "./legal";

const TOKEN = "0123456789abcdef0123456789abcdef";
const memory = () => {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    raw: m,
  };
};

describe("pending join", () => {
  test("saved before sign-in, read after it, cleared once joined", () => {
    const s = memory();
    savePendingJoin(TOKEN, 1000, s);
    expect(readPendingJoin(2000, s)).toBe(TOKEN);
    clearPendingJoin(s);
    expect(readPendingJoin(2000, s)).toBeNull();
    expect(s.raw.size).toBe(0);
  });
  test("expires after one hour; a future timestamp is not trusted", () => {
    const raw = serializePendingJoin(TOKEN, 1000);
    expect(parsePendingJoin(raw, 1000 + PENDING_JOIN_TTL_MS)).toBe(TOKEN);
    expect(parsePendingJoin(raw, 1000 + PENDING_JOIN_TTL_MS + 1)).toBeNull();
    expect(parsePendingJoin(raw, 999)).toBeNull();
  });
  test("malformed or hostile values give null", () => {
    for (const raw of [null, undefined, "", "x", "{", "[]", "{}", '{"token":1,"ts":1}', '{"token":"short","ts":1}',
      '{"token":"../../evil/path/........","ts":1}', `{"token":"${TOKEN}","ts":"1"}`]) {
      expect(parsePendingJoin(raw, 1)).toBeNull();
    }
  });
  test("only a well-formed token is stored", () => {
    const s = memory();
    savePendingJoin("a/b", 1, s);
    savePendingJoin("", 1, s);
    expect(s.raw.has(PENDING_JOIN_KEY)).toBe(false);
    expect(isValidJoinToken(TOKEN)).toBe(true);
  });
  test("never throws when storage is missing or broken", () => {
    const broken = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); }, removeItem: () => { throw new Error("x"); } };
    expect(() => savePendingJoin(TOKEN, 1, broken)).not.toThrow();
    expect(readPendingJoin(1, broken)).toBeNull();
    expect(() => clearPendingJoin(broken)).not.toThrow();
    expect(readPendingJoin(1, null)).toBeNull();
  });
});

describe("gate-exempt paths", () => {
  test("invitation links and legal pages are exempt; everything else stays behind the gate", () => {
    expect(isJoinPath(`/join/${TOKEN}`)).toBe(true);
    expect(isJoinPath(`/join/${TOKEN}/`)).toBe(true);
    for (const p of ["/join", "/join/", "/join/a/b", "/joiner/x", "/", "/budget"]) expect(isJoinPath(p)).toBe(false);
    for (const p of ["/privacy", "/terms", `/join/${TOKEN}`]) expect(isGateExemptPath(p)).toBe(true);
    for (const p of ["/", "/budget", "/ai-access", "/itinerary"]) expect(isGateExemptPath(p)).toBe(false);
  });
  test("the legal-only check is unchanged: a join link is not a legal page", () => {
    expect(isPublicLegalPath(`/join/${TOKEN}`)).toBe(false);
  });
});
