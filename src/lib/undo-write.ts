import { supabase } from "@/integrations/supabase/client";
import { diffPatch, restorableRow, type Row } from "@/lib/edit-guard";

/**
 * Writes with an exact undo (client side only, no new SQL):
 *  - updateWithUndo writes only the fields an edit really changes and keeps their values from
 *    before, so "בטל" puts back exactly those values;
 *  - deleteWithUndo reads the whole row first, deletes it, and "בטל" inserts it again with the
 *    same id and columns, plus the rows the delete cascaded and the links it set to null.
 * The client is a parameter so the unit tests run without Supabase.
 */
// Untyped on purpose: one helper serves several tables (the callers keep their own types).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Client = { from: (table: string) => any };
const db = () => supabase as unknown as Client;

export type UpdateResult<T extends Row> = {
  /** False when nothing differed: no write happened. */
  changed: boolean;
  keys: string[];
  patch: Partial<T>;
  prev: Partial<T>;
  undo: () => Promise<void>;
};

export async function updateWithUndo<T extends Row>(
  table: string,
  id: string,
  before: Row,
  patch: T,
  client: Client = db(),
): Promise<UpdateResult<T>> {
  const diff = diffPatch(before, patch);
  if (diff.keys.length === 0) {
    return { changed: false, keys: [], patch: diff.patch, prev: diff.prev, undo: async () => {} };
  }
  const { error } = await client.from(table).update(diff.patch).eq("id", id);
  if (error) throw error;
  return {
    changed: true,
    keys: diff.keys,
    patch: diff.patch,
    prev: diff.prev,
    undo: async () => {
      const { error: undoErr } = await client.from(table).update(diff.prev).eq("id", id);
      if (undoErr) throw undoErr;
    },
  };
}

/** Rows another table loses with this one (ON DELETE CASCADE): inserted again on undo. */
export type CascadeChild = { table: string; column: string };
/** Links another table drops (ON DELETE SET NULL): set back on undo where still empty. */
export type NulledLink = { table: string; column: string };

export const RECOMMENDATION_DELETE = {
  cascade: [{ table: "recommendation_sources", column: "recommendation_id" }],
  nulled: [
    { table: "day_entries", column: "linked_recommendation_id" },
    { table: "documents", column: "linked_recommendation_id" },
    { table: "expenses", column: "linked_recommendation_id" },
  ],
} as const satisfies { cascade: CascadeChild[]; nulled: NulledLink[] };

export type DeleteSnapshot = {
  table: string;
  rows: Row[];
  children: { table: string; rows: Row[] }[];
  links: { table: string; column: string; byParent: Record<string, string[]> }[];
};

/** Everything a delete of `ids` removes, read before the delete. */
export async function snapshotForDelete(
  table: string,
  ids: string[],
  opts: { cascade?: readonly CascadeChild[]; nulled?: readonly NulledLink[] } = {},
  client: Client = db(),
): Promise<DeleteSnapshot> {
  const { data: rows, error } = await client.from(table).select("*").in("id", ids);
  if (error) throw error;
  if (!rows || rows.length !== ids.length) throw new Error("השורה כבר לא קיימת");
  const children: DeleteSnapshot["children"] = [];
  for (const c of opts.cascade ?? []) {
    const { data, error: cErr } = await client.from(c.table).select("*").in(c.column, ids);
    if (cErr) throw cErr;
    children.push({ table: c.table, rows: (data ?? []) as Row[] });
  }
  const links: DeleteSnapshot["links"] = [];
  for (const l of opts.nulled ?? []) {
    const { data, error: lErr } = await client.from(l.table).select(`id, ${l.column}`).in(l.column, ids);
    if (lErr) throw lErr;
    const byParent: Record<string, string[]> = {};
    for (const r of (data ?? []) as Row[]) {
      const parent = String(r[l.column]);
      (byParent[parent] ??= []).push(String(r.id));
    }
    links.push({ table: l.table, column: l.column, byParent });
  }
  return { table, rows: rows as Row[], children, links };
}

/** Puts back what a delete removed: the rows (same ids), cascaded children, and nulled links. */
export async function restoreDeleted(snap: DeleteSnapshot, client: Client = db()): Promise<void> {
  const rows = snap.rows.map((r) => restorableRow(snap.table, r));
  const { error } = await client.from(snap.table).insert(rows);
  if (error) throw error;
  for (const c of snap.children) {
    if (c.rows.length === 0) continue;
    const { error: cErr } = await client.from(c.table).insert(c.rows.map((r) => restorableRow(c.table, r)));
    if (cErr) throw cErr;
  }
  for (const l of snap.links) {
    for (const [parent, childIds] of Object.entries(l.byParent)) {
      // Only rows that are still unlinked: a row linked to something else since is left alone.
      const { error: lErr } = await client
        .from(l.table)
        .update({ [l.column]: parent })
        .in("id", childIds)
        .is(l.column, null);
      if (lErr) throw lErr;
    }
  }
}

/** Reads, deletes, and returns the exact undo. */
export async function deleteWithUndo(
  table: string,
  ids: string | string[],
  opts: { cascade?: readonly CascadeChild[]; nulled?: readonly NulledLink[] } = {},
  client: Client = db(),
): Promise<{ snapshot: DeleteSnapshot; undo: () => Promise<void> }> {
  const list = Array.isArray(ids) ? ids : [ids];
  const snapshot = await snapshotForDelete(table, list, opts, client);
  const { error } = await client.from(table).delete().in("id", list);
  if (error) throw error;
  return { snapshot, undo: () => restoreDeleted(snapshot, client) };
}
