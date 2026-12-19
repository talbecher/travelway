// @ts-nocheck -- run with `bun test`
import { describe, expect, test } from "bun:test";
import {
  agoHe, approveInOrder, canApproveInBatch, confirmApproveAllHe, orderForApproval, outcomeFromStatus,
  summarizeDay, summarizeDocument, summarizeOps, summaryLineHe,
} from "./pending-proposals";

const P = (id, created_at, type = "day") => ({ id, created_at, type });

describe("orderForApproval", () => {
  test("oldest first, ties by id, input untouched", () => {
    const input = [P("c", "2026-05-02T10:00:00Z"), P("b", "2026-05-01T10:00:00Z"), P("a", "2026-05-02T10:00:00Z")];
    expect(orderForApproval(input).map((p) => p.id)).toEqual(["b", "a", "c"]);
    expect(input.map((p) => p.id)).toEqual(["c", "b", "a"]);
  });
});

describe("approveInOrder", () => {
  test("applies one at a time, in order", async () => {
    const seen = [];
    let active = 0;
    const res = await approveInOrder(["a", "b", "c"], async (x) => {
      active++;
      expect(active).toBe(1);
      seen.push(x);
      await new Promise((r) => setTimeout(r, 1));
      active--;
      return { ok: true };
    });
    expect(seen).toEqual(["a", "b", "c"]);
    expect(res).toEqual({ approved: ["a", "b", "c"], failed: null, notTried: [] });
  });

  test("stops at the first failure and never tries the rest", async () => {
    const seen = [];
    const res = await approveInOrder(["a", "b", "c", "d"], async (x) => {
      seen.push(x);
      return x === "b" ? outcomeFromStatus("day_changed") : { ok: true };
    });
    expect(seen).toEqual(["a", "b"]);
    expect(res.approved).toEqual(["a"]);
    expect(res.failed.item).toBe("b");
    expect(res.failed.reason).toContain("היום השתנה");
    expect(res.notTried).toEqual(["c", "d"]);
  });

  test("a thrown error stops the run as 'no answer'", async () => {
    const res = await approveInOrder(["a", "b"], async () => { throw new Error("network"); });
    expect(res.approved).toEqual([]);
    expect(res.failed.item).toBe("a");
    expect(res.failed.reason).toContain("לא התקבלה תשובה");
    expect(res.notTried).toEqual(["b"]);
  });

  test("reports progress after each success", async () => {
    const ticks = [];
    await approveInOrder([1, 2], async () => ({ ok: true }), (d, t) => ticks.push(`${d}/${t}`));
    expect(ticks).toEqual(["1/2", "2/2"]);
  });
});

describe("outcomeFromStatus", () => {
  test("done and already_applied succeed; anything else fails in Hebrew", () => {
    expect(outcomeFromStatus("done")).toEqual({ ok: true });
    expect(outcomeFromStatus("already_applied")).toEqual({ ok: true });
    for (const st of ["duplicates", "conflict", "stale_view", "expired", "token_revoked", "in_progress", undefined, "weird"]) {
      const o = outcomeFromStatus(st);
      expect(o.ok).toBe(false);
      expect(o.reason).toMatch(/[א-ת]/);
    }
  });
});

describe("batch and texts", () => {
  test("documents are left out of approve-all", () => {
    expect(canApproveInBatch({ type: "document" })).toBe(false);
    for (const t of ["day", "itinerary", "expenses", "checklist"]) expect(canApproveInBatch({ type: t })).toBe(true);
  });
  test("confirm text", () => {
    expect(confirmApproveAllHe(3)).toBe("לאשר 3 הצעות? ימים קיימים יוחלפו רק לפי מה שכל הצעה מציגה.");
    expect(confirmApproveAllHe(1)).toContain("הצעה אחת");
  });
  test("agoHe", () => {
    const now = Date.parse("2026-05-02T12:00:00Z");
    expect(agoHe("2026-05-02T11:55:00Z", now)).toBe("לפני 5 דקות");
    expect(agoHe("2026-05-02T09:00:00Z", now)).toBe("לפני 3 שעות");
    expect(agoHe("2026-05-01T12:00:00Z", now)).toBe("אתמול");
  });
});

describe("summaries", () => {
  test("day: day number, date, count and first names", () => {
    const s = summarizeDay({ day_id: "d1", day_number: 3, date: "2026-04-12", entry_count: 5,
      entries: [{ title: "מקדש" }, { title: "ראמן" }, { title: "שוק" }, { title: "מוזיאון" }] });
    expect(s).toEqual({ when: "יום 3 · 12.04.2026", count: 5, names: ["מקדש", "ראמן", "שוק"], dayIds: ["d1"] });
    expect(summaryLineHe({ type: "day", ...s })).toBe("5 תחנות: מקדש, ראמן, שוק…");
  });
  test("itinerary: values for add, set or current row for update, days from the view", () => {
    const s = summarizeOps({
      days: { d1: { date: "2026-04-12", day_number: 3 }, d2: { date: "2026-04-14", day_number: 5 } },
      ops: [
        { op: { op: "add", day_id: "d2", values: { title: "פארק" } } },
        { op: { op: "update", day_id: "d1", set: { time_of_day: "10:00" } }, current: { title: "מקדש" } },
      ],
    });
    expect(s).toEqual({ when: "12.04.2026–14.04.2026", count: 2, names: ["פארק", "מקדש"], dayIds: ["d2", "d1"] });
  });
  test("checklist: fields on the op itself", () => {
    const s = summarizeOps({ ops: [{ op: { op: "add", title: "דרכון", due_date: "2026-03-01" } }] });
    expect(s.names).toEqual(["דרכון"]);
    expect(s.when).toBe("01.03.2026");
    expect(summaryLineHe({ type: "checklist", ...s })).toBe("משימה אחת: דרכון");
  });
  test("expenses: description and expense date", () => {
    const s = summarizeOps({ ops: [{ op: { op: "add", values: { description: "רכבת", expense_date: "2026-04-12" } } }] });
    expect(s.names).toEqual(["רכבת"]);
    expect(s.when).toBe("12.04.2026");
  });
  test("document: proposed title, else the current one", () => {
    expect(summarizeDocument({ fields: { title: "ביטוח" } }).names).toEqual(["ביטוח"]);
    expect(summarizeDocument({ fields: {}, current: { title: "כרטיס" } }).names).toEqual(["כרטיס"]);
  });
  test("bad shapes do not throw", () => {
    expect(summarizeOps({}).count).toBe(0);
    expect(summarizeDay({}).count).toBe(0);
  });
});
