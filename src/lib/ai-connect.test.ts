// @ts-nocheck -- run with `bun test`
import { describe, expect, test } from "bun:test";
import { CONNECT_CARDS, MCP_URL, connectionPermsHe, isLiveConnection, relativeDayHe, splitTokens, type TokenRow } from "./ai-connect";

const NOW = Date.parse("2026-12-19T12:00:00Z");
const DAY = 86400_000;
const iso = (ms: number) => new Date(ms).toISOString();
const row = (o: Partial<TokenRow>): TokenRow => ({
  id: "x", kind: "oauth", label: "Claude", trip_id: "t", trip_title: "יפן", scopes: ["read"],
  created_at: iso(NOW - 5 * DAY), expires_at: iso(NOW + 25 * DAY), refresh_expires_at: iso(NOW + 85 * DAY),
  revoked_at: null, last_used_at: null, ...o,
});

describe("connections vs keys", () => {
  test("live OAuth connection: not revoked and refresh still valid", () => {
    expect(isLiveConnection(row({}), NOW)).toBe(true);
    expect(isLiveConnection(row({ expires_at: iso(NOW - DAY) }), NOW)).toBe(true); // access expired, client refreshes
    expect(isLiveConnection(row({ expires_at: iso(NOW - DAY), refresh_expires_at: iso(NOW - 1) }), NOW)).toBe(false);
    expect(isLiveConnection(row({ revoked_at: iso(NOW) }), NOW)).toBe(false);
    expect(isLiveConnection(row({ kind: "pat" }), NOW)).toBe(false);
  });
  test("split: live connections sorted by last use; keys are every non-OAuth row", () => {
    const rows = [
      row({ id: "old", last_used_at: iso(NOW - 3 * DAY) }),
      row({ id: "new", last_used_at: iso(NOW - DAY) }),
      row({ id: "gone", revoked_at: iso(NOW - DAY) }),
      row({ id: "k1", kind: "pat" }),
      row({ id: "k2", kind: undefined }),
    ];
    const { connections, keys } = splitTokens(rows, NOW);
    expect(connections.map((c) => c.id)).toEqual(["new", "old"]);
    expect(keys.map((k) => k.id)).toEqual(["k1", "k2"]);
  });
});

describe("texts", () => {
  test("relative day", () => {
    expect(relativeDayHe(null, NOW)).toBe("עוד לא");
    expect(relativeDayHe(iso(NOW - 3600_000), NOW)).toBe("היום");
    expect(relativeDayHe(iso(NOW - DAY), NOW)).toBe("אתמול");
    expect(relativeDayHe(iso(NOW - 4 * DAY), NOW)).toBe("לפני 4 ימים");
    expect(relativeDayHe("bad", NOW)).toBe("—");
  });
  test("permissions", () => {
    expect(connectionPermsHe(["read"])).toBe("קריאה בלבד");
    expect(connectionPermsHe(["read", "propose_day", "propose_itinerary", "propose_expenses"])).toBe("קריאה והצעות: מסלול, הוצאות");
  });
  test("cards: Claude and ChatGPT, three steps each, the production MCP URL", () => {
    expect(MCP_URL).toBe("https://travelway.lovable.app/api/mcp");
    expect(CONNECT_CARDS.map((c) => [c.id, c.steps.length])).toEqual([["claude", 3], ["chatgpt", 3]]);
    expect(CONNECT_CARDS[1].note).toBe("בחלק מהמנויים ChatGPT יכול רק לקרוא.");
  });
});
