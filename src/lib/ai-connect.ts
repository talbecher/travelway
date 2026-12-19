/**
 * The "חיבור AI" page: texts and the pure rules that split the user's api_tokens rows into
 * OAuth connections (Claude, ChatGPT) and manual keys. Display only; no writes here.
 */
export const MCP_URL = "https://travelway.lovable.app/api/mcp";

export const AI_CONNECT_INTRO =
  'חברו את ה-AI שלכם וקבלו עוזר אישי לטיול: שאלו על הלו"ז, בקשו הצעות, והוא יציע שינויים שתאשרו באפליקציה.';

export type ConnectCard = { id: "claude" | "chatgpt"; title: string; steps: string[]; note?: string };

export const CONNECT_CARDS: ConnectCard[] = [
  {
    id: "claude",
    title: "Claude",
    steps: [
      "ב-claude.ai: הגדרות ← Connectors ← Add custom connector.",
      "הדביקו את הכתובת, בלי למלא שום דבר נוסף, ולחצו Connect.",
      "בחרו טיול ואשרו.",
    ],
  },
  {
    id: "chatgpt",
    title: "ChatGPT",
    steps: [
      "ב-chatgpt.com: הגדרות ← Apps & Connectors ← Advanced settings, והפעילו Developer mode.",
      "חזרו ל-Apps & Connectors, לחצו Create, הדביקו את הכתובת ובחרו OAuth.",
      "בחרו טיול ואשרו.",
    ],
    note: "בחלק מהמנויים ChatGPT יכול רק לקרוא.",
  },
];

export type TokenRow = {
  id: string;
  kind?: string | null;
  label: string;
  trip_id: string | null;
  trip_title: string | null;
  scopes: string[];
  created_at: string;
  expires_at: string;
  refresh_expires_at?: string | null;
  revoked_at: string | null;
  last_used_at: string | null;
};

/**
 * An OAuth connection stays alive while its refresh token is valid: the 30-day access token is
 * renewed by the client, so an expired access token alone does not end the connection.
 */
export function isLiveConnection(t: TokenRow, now: number): boolean {
  if (t.kind !== "oauth" || t.revoked_at) return false;
  const until = Math.max(Date.parse(t.expires_at) || 0, Date.parse(t.refresh_expires_at ?? "") || 0);
  return until > now;
}

/** Live OAuth connections (most recently used first) and manual keys (as listed by the server). */
export function splitTokens(rows: TokenRow[], now: number): { connections: TokenRow[]; keys: TokenRow[] } {
  const connections = rows
    .filter((t) => isLiveConnection(t, now))
    .sort((a, b) => lastActivity(b) - lastActivity(a));
  const keys = rows.filter((t) => t.kind !== "oauth");
  return { connections, keys };
}

const lastActivity = (t: TokenRow) => Date.parse(t.last_used_at ?? "") || Date.parse(t.created_at) || 0;

/** "היום", "אתמול", "לפני 5 ימים", or the date; "עוד לא" when never used. */
export function relativeDayHe(iso: string | null, now: number): string {
  if (!iso) return "עוד לא";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "—";
  const day = (ms: number) => Math.floor((ms + 3 * 3600_000) / 86400_000); // Israel-ish day boundary
  const diff = day(now) - day(t);
  if (diff <= 0) return "היום";
  if (diff === 1) return "אתמול";
  if (diff < 30) return `לפני ${diff} ימים`;
  return new Date(t).toLocaleDateString("he-IL");
}

/** What the connection may do, in short Hebrew. */
export function connectionPermsHe(scopes: string[]): string {
  const can = [
    scopes.includes("propose_day") || scopes.includes("propose_itinerary") ? "מסלול" : null,
    scopes.includes("propose_checklist") ? "צ'קליסט" : null,
    scopes.includes("propose_expenses") ? "הוצאות" : null,
    scopes.includes("upload_documents") ? "מסמכים" : null,
  ].filter(Boolean);
  return can.length ? `קריאה והצעות: ${can.join(", ")}` : "קריאה בלבד";
}
