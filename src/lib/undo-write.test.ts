// @ts-nocheck -- run with `bun test`; bun:test types are not installed for tsc
import { describe, expect, mock, test } from "bun:test";

mock.module("@/integrations/supabase/client", () => ({ supabase: {} }));
const { deleteWithUndo, RECOMMENDATION_DELETE, updateWithUndo } = await import("./undo-write");

/** Minimal in-memory stand-in for the Supabase query builder (select/insert/update/delete). */
function fakeDb(tables: Record<string, any[]>) {
  const log: any[] = [];
  const from = (table: string) => {
    const filters: Array<(r: any) => boolean> = [];
    let op: { kind: string; value?: any } = { kind: "select" };
    const run = () => {
      const rows = (tables[table] ??= []);
      const match = rows.filter((r) => filters.every((f) => f(r)));
      log.push({ table, op: op.kind, value: op.value, count: match.length });
      if (op.kind === "update") match.forEach((r) => Object.assign(r, op.value));
      if (op.kind === "delete") tables[table] = rows.filter((r) => !match.includes(r));
      if (op.kind === "insert") {
        for (const r of [].concat(op.value)) {
          if (rows.some((x) => x.id && x.id === r.id)) return { data: null, error: new Error("duplicate") };
          rows.push({ ...r });
        }
      }
      return { data: op.kind === "select" ? match.map((r) => ({ ...r })) : null, error: null };
    };
    const b: any = {
      select: () => b,
      update: (v) => ((op = { kind: "update", value: v }), b),
      delete: () => ((op = { kind: "delete" }), b),
      insert: (v) => ((op = { kind: "insert", value: v }), Promise.resolve(run())),
      eq: (c, v) => (filters.push((r) => r[c] === v), b),
      in: (c, vs) => (filters.push((r) => vs.includes(r[c])), b),
      is: (c, v) => (filters.push((r) => (r[c] ?? null) === v), b),
      then: (res, rej) => Promise.resolve(run()).then(res, rej),
    };
    return b;
  };
  return { client: { from }, tables, log };
}

describe("updateWithUndo", () => {
  test("writes only changed fields and undo restores exactly them", async () => {
    const db = fakeDb({ day_entries: [{ id: "e1", title: "Fushimi", description: "long text", time_of_day: "09:00" }] });
    const before = { ...db.tables.day_entries[0] };
    const res = await updateWithUndo("day_entries", "e1", before, { title: "Fushimi", description: "", time_of_day: "09:00" }, db.client);
    expect(res.changed).toBe(true);
    expect(res.patch).toEqual({ description: "" });
    expect(db.tables.day_entries[0].description).toBe("");
    // Another field edited meanwhile is not touched by the undo.
    db.tables.day_entries[0].time_of_day = "10:00";
    await res.undo();
    expect(db.tables.day_entries[0]).toEqual({ id: "e1", title: "Fushimi", description: "long text", time_of_day: "10:00" });
  });
  test("no change → no write", async () => {
    const db = fakeDb({ expenses: [{ id: "x", description: "a" }] });
    const res = await updateWithUndo("expenses", "x", { description: "a" }, { description: "a" }, db.client);
    expect(res.changed).toBe(false);
    expect(db.log).toEqual([]);
  });
});

describe("deleteWithUndo", () => {
  test("a stop comes back with the same id and every column", async () => {
    const row = { id: "e1", day_id: "d1", title: "Ramen", description: "notes", linked_recommendation_id: "r1", display_order: 3 };
    const db = fakeDb({ day_entries: [{ ...row }] });
    const { undo } = await deleteWithUndo("day_entries", "e1", {}, db.client);
    expect(db.tables.day_entries).toEqual([]);
    await undo();
    expect(db.tables.day_entries).toEqual([row]);
  });
  test("a recommendation comes back with its sources and links (not its generated column)", async () => {
    const db = fakeDb({
      recommendations: [{ id: "r1", name: "Ichiran", name_norm: "ichiran" }],
      recommendation_sources: [{ recommendation_id: "r1", source_id: "s1", created_at: "t" }],
      day_entries: [{ id: "e1", linked_recommendation_id: "r1" }, { id: "e2", linked_recommendation_id: null }],
      documents: [{ id: "doc", linked_recommendation_id: "r1" }],
      expenses: [],
    });
    const { undo } = await deleteWithUndo("recommendations", "r1", RECOMMENDATION_DELETE, db.client);
    // What the database does on delete: cascade + set null.
    db.tables.recommendation_sources = [];
    db.tables.day_entries[0].linked_recommendation_id = null;
    db.tables.documents[0].linked_recommendation_id = null;
    // A stop relinked elsewhere meanwhile is left alone.
    db.tables.day_entries[1].linked_recommendation_id = null;
    await undo();
    expect(db.tables.recommendations).toEqual([{ id: "r1", name: "Ichiran" }]);
    expect(db.tables.recommendation_sources).toEqual([{ recommendation_id: "r1", source_id: "s1", created_at: "t" }]);
    expect(db.tables.day_entries[0].linked_recommendation_id).toBe("r1");
    expect(db.tables.day_entries[1].linked_recommendation_id).toBe(null);
    expect(db.tables.documents[0].linked_recommendation_id).toBe("r1");
  });
  test("a missing row is not deleted blindly", async () => {
    const db = fakeDb({ expenses: [] });
    await expect(deleteWithUndo("expenses", "gone", {}, db.client)).rejects.toThrow();
  });
});
