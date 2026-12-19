/**
 * Pending proposals inbox: the pure rules (order, summaries, Hebrew reasons, approve-all runner).
 * The reads and the apply calls live in pending-proposals.client.ts and use only what the
 * proposal pages already use: table reads under RLS, the get_*_proposal_view RPCs and the
 * apply_* RPCs with the same arguments. No check is skipped: every apply runs on the server with
 * the values the view shows right now, and the first failure stops the run.
 */

export type ProposalType = "day" | "itinerary" | "expenses" | "checklist" | "document";

export type PendingProposal = {
  type: ProposalType;
  id: string;
  created_at: string;
  token_id: string | null;
  /** "יום 3 · 12.04" or the dates the proposal touches. */
  when: string | null;
  count: number;
  names: string[];
  /** Day ids to resort by time after an itinerary/day apply. */
  dayIds: string[];
};

export const TYPE_LABEL_HE: Record<ProposalType, string> = {
  day: "תכנון יום",
  itinerary: "תחנות במסלול",
  expenses: "הוצאות",
  checklist: "צ'קליסט",
  document: "מסמך",
};

export const PROPOSAL_HREF: Record<ProposalType, string> = {
  day: "/day-proposals/$id",
  itinerary: "/item-proposals/$id",
  expenses: "/item-proposals/$id",
  checklist: "/checklist-proposals/$id",
  document: "/document-proposals/$id",
};

/** Documents need a file chosen in the app, so they are approved only on their own page. */
export const canApproveInBatch = (p: Pick<PendingProposal, "type">) => p.type !== "document";

/** Oldest first; ties by id, so the order never changes between renders. */
export function orderForApproval<T extends Pick<PendingProposal, "created_at" | "id">>(list: T[]): T[] {
  return [...list].sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
}

export const confirmApproveAllHe = (n: number) =>
  `לאשר ${n === 1 ? "הצעה אחת" : `${n} הצעות`}? ימים קיימים יוחלפו רק לפי מה שכל הצעה מציגה.`;

const fmtDate = (d: string) => d.split("-").reverse().join(".");

// ---------- summaries from the view RPCs ----------
type J = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const NAMES_MAX = 3;

export function summarizeDay(v: J): Pick<PendingProposal, "when" | "count" | "names" | "dayIds"> {
  const entries = Array.isArray(v.entries) ? (v.entries as J[]) : [];
  const date = s(v.date);
  return {
    when: [v.day_number != null ? `יום ${v.day_number}` : null, date ? fmtDate(date) : null].filter(Boolean).join(" · ") || null,
    count: typeof v.entry_count === "number" ? v.entry_count : entries.length,
    names: entries.map((e) => s(e.title)).filter((x): x is string => !!x).slice(0, NAMES_MAX),
    dayIds: s(v.day_id) ? [String(v.day_id)] : [],
  };
}

/**
 * Item proposals keep the values in op.values (add) or op.set (update); checklist proposals keep
 * them on the op itself. An update without a new name falls back to the current row's name.
 */
export function summarizeOps(v: J): Pick<PendingProposal, "when" | "count" | "names" | "dayIds"> {
  const ops = Array.isArray(v.ops) ? (v.ops as J[]) : [];
  const days = (v.days && typeof v.days === "object" ? v.days : {}) as Record<string, { date?: string; day_number?: number }>;
  const names: string[] = [];
  const dayIds = new Set<string>();
  const dates = new Set<string>();
  for (const o of ops) {
    const op = (o.op ?? {}) as J;
    const fields = ((op.values ?? op.set ?? op) || {}) as J;
    const cur = (o.current ?? {}) as J;
    const name = s(fields.title) ?? s(fields.description) ?? s(cur.title) ?? s(cur.description);
    if (name && names.length < NAMES_MAX) names.push(name);
    const dayId = s(op.day_id);
    if (dayId) {
      dayIds.add(dayId);
      const d = days[dayId];
      if (d?.date) dates.add(d.date);
    }
    const date = s(fields.expense_date) ?? s(fields.due_date);
    if (date) dates.add(date);
  }
  const sorted = [...dates].sort();
  return {
    when: sorted.length ? (sorted.length === 1 ? fmtDate(sorted[0]) : `${fmtDate(sorted[0])}–${fmtDate(sorted[sorted.length - 1])}`) : null,
    count: ops.length,
    names,
    dayIds: [...dayIds],
  };
}

export function summarizeDocument(v: J): Pick<PendingProposal, "when" | "count" | "names" | "dayIds"> {
  const f = (v.fields && typeof v.fields === "object" ? v.fields : {}) as J;
  const cur = (v.current && typeof v.current === "object" ? v.current : {}) as J;
  const title = s(f.title) ?? s(cur.title);
  const date = s(f.valid_date);
  return { when: date ? fmtDate(date) : null, count: 1, names: title ? [title] : [], dayIds: [] };
}

const UNIT_HE: Record<Exclude<ProposalType, "document">, [string, string]> = {
  day: ["תחנה אחת", "תחנות"],
  itinerary: ["תחנה אחת", "תחנות"],
  expenses: ["הוצאה אחת", "הוצאות"],
  checklist: ["משימה אחת", "משימות"],
};

export function summaryLineHe(p: Pick<PendingProposal, "type" | "count" | "names">): string {
  const head = p.type === "document" ? "מסמך" : p.count === 1 ? UNIT_HE[p.type][0] : `${p.count} ${UNIT_HE[p.type][1]}`;
  return p.names.length ? `${head}: ${p.names.join(", ")}${p.count > p.names.length ? "…" : ""}` : head;
}

/** "לפני 5 דקות", "לפני 3 שעות", "אתמול", "לפני 4 ימים". */
export function agoHe(iso: string, now: number): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  const min = Math.max(0, Math.round((now - t) / 60_000));
  if (min < 1) return "עכשיו";
  if (min < 60) return min === 1 ? "לפני דקה" : `לפני ${min} דקות`;
  const h = Math.round(min / 60);
  if (h < 24) return h === 1 ? "לפני שעה" : `לפני ${h} שעות`;
  const d = Math.round(h / 24);
  return d === 1 ? "אתמול" : `לפני ${d} ימים`;
}

// ---------- apply outcomes ----------
export type ApplyOutcome = { ok: true } | { ok: false; reason: string };

const REASON_HE: Record<string, string> = {
  day_changed: "היום השתנה מאז ההצעה. פתחו אותה כדי לבדוק ולאשר מחדש.",
  conflict: "חלק מהפריטים השתנו מאז ההצעה. בקשו מהצ'אט הצעה חדשה.",
  duplicates: "יש בהצעה פריטים כפולים. פתחו אותה כדי להחליט מה להוסיף.",
  stale_view: "ההצעה השתנתה בזמן האישור. פתחו אותה ובדקו שוב.",
  expired: "תוקף ההצעה פג.",
  token_revoked: "החיבור ששלח את ההצעה נותק.",
  rejected: "ההצעה כבר נדחתה.",
  in_progress: "ההצעה כבר באישור ממכשיר אחר. נסו שוב בעוד רגע.",
  not_pending: "ההצעה כבר לא ממתינה.",
  no_answer: "לא התקבלה תשובה מהשרת. ייתכן שההצעה כן אושרה: פתחו אותה כדי לבדוק.",
};

/** done and already_applied are success; anything else stops the run with a plain reason. */
export function outcomeFromStatus(status: string | null | undefined): ApplyOutcome {
  if (status === "done" || status === "already_applied") return { ok: true };
  return { ok: false, reason: REASON_HE[status ?? ""] ?? "האישור לא הושלם. פתחו את ההצעה כדי לבדוק." };
}

export const reasonHe = (code: string) => REASON_HE[code] ?? "האישור לא הושלם. פתחו את ההצעה כדי לבדוק.";

export type RunResult<T> = { approved: T[]; failed: { item: T; reason: string } | null; notTried: T[] };

/**
 * Approves one by one, in the given order, and stops at the first failure (a thrown error counts
 * as "no answer": the outcome is unknown, so nothing after it is tried).
 */
export async function approveInOrder<T>(
  items: T[],
  applyOne: (item: T) => Promise<ApplyOutcome>,
  onProgress?: (done: number, total: number) => void,
): Promise<RunResult<T>> {
  const approved: T[] = [];
  for (let i = 0; i < items.length; i++) {
    let out: ApplyOutcome;
    try {
      out = await applyOne(items[i]);
    } catch {
      out = { ok: false, reason: REASON_HE.no_answer };
    }
    if (!out.ok) return { approved, failed: { item: items[i], reason: out.reason }, notTried: items.slice(i + 1) };
    approved.push(items[i]);
    onProgress?.(approved.length, items.length);
  }
  return { approved, failed: null, notTried: [] };
}
