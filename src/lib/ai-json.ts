// Pure helpers that find the JSON part of a pasted AI answer and repair what chat models and
// copy-paste commonly break. No imports with side effects: safe for client, server and tests.
//
// Handles: text around the JSON, ```json / ``` / ~~~ fences (also an unclosed last fence),
// several blocks (the last one that parses and is accepted wins), trailing commas, // and /* */
// comments, smart double quotes used as JSON quotes, bidi control marks and non-breaking spaces,
// and a root array. A cut-off answer is reported as "truncated".

export type JsonPickError = "not_found" | "truncated" | "invalid";
export type JsonPick = { ok: true; value: unknown } | { ok: false; error: JsonPickError };

/** Plain-language Hebrew messages for the paste flows. */
export const JSON_ERROR_HE: Record<JsonPickError | "format" | "empty", string> = {
  truncated: "נראה שהתשובה נקטעה. כתבו ל-AI 'המשך' והדביקו את שתי ההודעות יחד.",
  not_found: "לא מצאנו את הרשימה בתשובה. ודאו שהעתקתם את כל התשובה, כולל החלק שבסוף.",
  invalid: "החלק עם הרשימה בתשובה פגום. בקשו מה-AI לשלוח אותו שוב, בבלוק אחד.",
  format: "התשובה לא בפורמט שהאפליקציה מכירה. העתיקו שוב את הבקשה מהאפליקציה ושלחו אותה ל-AI.",
  empty: "לא מצאנו בתשובה פריטים לייבוא.",
};

const MAX_TEXT = 500_000;
const MAX_UNCLOSED_RESTARTS = 50;

// Bidi controls (LRM, RLM, ALM, embeddings/overrides, isolates) and BOM / zero-width chars.
const INVISIBLE_RE = /[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF\u061C]/g;
// No-break and other unusual spaces.
const SPACE_RE = /[\u00A0\u2007\u202F\u2000-\u200A\u3000]/g;

export function cleanAIText(raw: string): string {
  return (raw ?? "").replace(INVISIBLE_RE, "").replace(SPACE_RE, " ").replace(/\r\n?/g, "\n");
}

const OPEN_SMART = new Set(["\u201C", "\u201E", "\u201F"]); // “ „ ‟
const CLOSE_SMART = new Set(["\u201D", "\u201C", "\u201F", '"']); // ” “ ‟ "

/**
 * String-aware repair: smart double quotes that delimit strings become ASCII quotes (ASCII quotes
 * inside such a string are escaped), comments outside strings are removed, and trailing commas
 * before } or ] are dropped. Text inside ASCII-quoted strings is never changed.
 */
export function repairJson(src: string): string {
  let out = "";
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    if (c === '"') {
      // ASCII string: copy verbatim up to the matching unescaped quote.
      let j = i + 1;
      while (j < n && src[j] !== '"') j += src[j] === "\\" ? 2 : 1;
      out += src.slice(i, Math.min(j + 1, n));
      i = j + 1;
      continue;
    }
    if (OPEN_SMART.has(c) || c === "\u201D") {
      // Smart-quoted string: closes at the next smart or ASCII double quote.
      let j = i + 1;
      let body = "";
      while (j < n && !CLOSE_SMART.has(src[j])) {
        if (src[j] === "\\" && j + 1 < n) { body += src[j] + src[j + 1]; j += 2; continue; }
        body += src[j];
        j++;
      }
      out += `"${body}"`;
      i = j + 1;
      continue;
    }
    if (c === "/" && src[i + 1] === "/") {
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      const end = src.indexOf("*/", i + 2);
      i = end === -1 ? n : end + 2;
      continue;
    }
    if (c === ",") {
      let j = i + 1;
      while (j < n && /\s/.test(src[j])) j++;
      // Also look past a comment between the comma and the closer.
      if (src[j] === "}" || src[j] === "]") { i++; continue; }
      if (src[j] === "/" && (src[j + 1] === "/" || src[j + 1] === "*")) {
        const rest = repairJson(src.slice(j)).trimStart();
        if (rest.startsWith("}") || rest.startsWith("]")) { i++; continue; }
      }
    }
    out += c;
    i++;
  }
  return out;
}

/** Index of the bracket that closes the one at `start`, or -1 if the text ends first. */
function matchClose(text: string, start: number): number {
  const stack: string[] = [];
  let i = start;
  const n = text.length;
  while (i < n) {
    const c = text[i];
    if (c === '"') {
      i++;
      while (i < n && text[i] !== '"') i += text[i] === "\\" ? 2 : 1;
      if (i >= n) return -1;
      i++;
      continue;
    }
    if (OPEN_SMART.has(c) || c === "\u201D") {
      i++;
      while (i < n && !CLOSE_SMART.has(text[i])) i++;
      if (i >= n) return -1;
      i++;
      continue;
    }
    if (c === "{" || c === "[") stack.push(c === "{" ? "}" : "]");
    else if (c === "}" || c === "]") {
      if (stack.pop() !== c) return -2; // mismatched: not JSON from here
      if (!stack.length) return i;
    }
    i++;
  }
  return -1;
}

type Candidate = { text: string; end: number };

function fencedBlocks(text: string): { blocks: Candidate[]; unclosed: Candidate | null } {
  const blocks: Candidate[] = [];
  const re = /(```|~~~)[^\n`]*\n?/g;
  let m: RegExpExecArray | null;
  let unclosed: Candidate | null = null;
  while ((m = re.exec(text))) {
    const fence = m[1];
    const bodyStart = m.index + m[0].length;
    const close = text.indexOf(fence, bodyStart);
    if (close === -1) {
      unclosed = { text: text.slice(bodyStart).trim(), end: text.length };
      break;
    }
    blocks.push({ text: text.slice(bodyStart, close).trim(), end: close });
    re.lastIndex = close + fence.length;
  }
  return { blocks, unclosed };
}

/**
 * Top-level bracket segments of the text. An opener that looks like JSON and never closes (a cut-off
 * answer) contains everything after it, so segments nested inside it are dropped: a partial answer
 * must never be imported as if it were whole.
 */
function bracketSegments(text: string): { segments: Candidate[]; lastUnclosed: number } {
  const found: Array<Candidate & { start: number }> = [];
  const unclosedJson: number[] = [];
  let restarts = 0;
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === "{" || c === "[") {
      const end = matchClose(text, i);
      if (end >= 0) {
        found.push({ text: text.slice(i, end + 1), end, start: i });
        i = end + 1;
        continue;
      }
      if (end === -1) {
        if (looksLikeJsonStart(text, i)) unclosedJson.push(i);
        if (++restarts > MAX_UNCLOSED_RESTARTS) break;
      }
    }
    i++;
  }
  const firstUnclosed = unclosedJson.length ? unclosedJson[0] : Infinity;
  return {
    segments: found.filter((f) => f.start < firstUnclosed).map(({ text: t, end }) => ({ text: t, end })),
    lastUnclosed: unclosedJson.length ? unclosedJson[unclosedJson.length - 1] : -1,
  };
}

function tryParse(s: string): { ok: true; value: unknown } | { ok: false } {
  try { return { ok: true, value: JSON.parse(s) }; } catch { /* try repaired */ }
  try { return { ok: true, value: JSON.parse(repairJson(s)) }; } catch { return { ok: false }; }
}

/** Looks like the start of JSON data (an object key or a nested value), not prose in brackets. */
function looksLikeJsonStart(text: string, at: number): boolean {
  return /^[{[]\s*["\u201C\u201E{[\]}]/.test(text.slice(at, at + 40));
}

/**
 * Finds the JSON value in a pasted answer. `accept` decides whether a parsed value has the expected
 * shape (so a stray "[1]" in the prose never wins). The last accepted candidate in the text wins.
 */
export function pickJson(raw: string, accept: (v: unknown) => boolean): JsonPick {
  const text = cleanAIText(raw).slice(0, MAX_TEXT).trim();
  if (!text) return { ok: false, error: "not_found" };

  const { blocks, unclosed } = fencedBlocks(text);
  const { segments, lastUnclosed } = bracketSegments(text);
  const candidates: Candidate[] = [...blocks, ...segments];
  if (unclosed) candidates.push(unclosed);
  // Inside a fence, also try bracket segments (a fence may hold prose plus JSON).
  for (const b of [...blocks, ...(unclosed ? [unclosed] : [])]) {
    for (const s of bracketSegments(b.text).segments) candidates.push({ text: s.text, end: b.end - 0.5 });
  }
  candidates.sort((a, b) => a.end - b.end);

  let sawJsonLike = false;
  for (let k = candidates.length - 1; k >= 0; k--) {
    const c = candidates[k].text;
    if (!c) continue;
    const p = tryParse(c);
    if (p.ok) {
      if (p.value && typeof p.value === "object" && accept(p.value)) return { ok: true, value: p.value };
    } else if (/^[{[]/.test(c) && looksLikeJsonStart(c, 0)) {
      sawJsonLike = true;
    }
  }
  const truncated = (!!unclosed && /[{[]/.test(unclosed.text)) || lastUnclosed >= 0;
  if (truncated) return { ok: false, error: "truncated" };
  return { ok: false, error: sawJsonLike ? "invalid" : "not_found" };
}

// ---------- loose values ----------

const HE_WORD_TIMES: Array<[RegExp, number]> = [
  [/אחר[\s-]*ה?צהר(י)?יים|אחה["״'׳]?צ/, 15],
  [/צהר(י)?יים|\bnoon\b|midday/i, 12],
  [/בוקר|\bmorning\b/i, 9],
  [/ערב|\bevening\b/i, 19],
  [/לילה|\bnight\b/i, 21],
  [/\bafternoon\b/i, 15],
];

/**
 * "09:00", "9:30", "9.30", "9am", "9:30 pm", "12pm", "21:00-23:00" (first time), "8 בערב",
 * "בבוקר" → HH:MM. Returns null when no time can be read.
 */
export function looseTime(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = cleanAIText(String(v)).trim().toLowerCase();
  if (!s) return null;
  const word = HE_WORD_TIMES.find(([re]) => re.test(s));
  const m = s.match(/(\d{1,2})(?:\s*[:.]\s*(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/);
  if (m && (m[2] !== undefined || m[3] || word)) {
    let h = parseInt(m[1], 10);
    const mi = m[2] !== undefined ? parseInt(m[2], 10) : 0;
    if (h > 24 || mi > 59) return word ? fmt(word[1], 0) : null;
    const ap = m[3]?.replace(/\./g, "");
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    if (!ap && word && word[1] >= 15 && h < 12) h += 12;
    if (!ap && word && word[1] === 12 && h >= 1 && h <= 6) h += 12;
    if (h === 24) h = 0;
    return fmt(h, mi);
  }
  return word ? fmt(word[1], 0) : null;
}
const fmt = (h: number, m: number) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;

/** 3, "3", "יום 3", "Day 3" → 3. */
export function looseDayNumber(v: unknown): number | null {
  if (typeof v === "number") return Number.isInteger(v) ? v : null;
  if (typeof v !== "string") return null;
  const m = cleanAIText(v).match(/\d{1,3}/);
  return m ? parseInt(m[0], 10) : null;
}

/** "2031-05-04", "2031-05-04T…" → "2031-05-04". */
export function looseDate(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const m = cleanAIText(v).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/** "פריט אחד דולג כי חסר לו שם." / "3 פריטים דולגו כי חסר להם שם." */
export function skippedNoteHe(counts: { missingName: number; badDay: number; invalid: number }): string[] {
  const out: string[] = [];
  const line = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);
  if (counts.missingName) out.push(line(counts.missingName, "פריט אחד דולג כי חסר לו שם.", "פריטים דולגו כי חסר להם שם."));
  if (counts.badDay) out.push(line(counts.badDay, "פריט אחד דולג כי היום שלו לא קיים בטיול.", "פריטים דולגו כי היום שלהם לא קיים בטיול."));
  if (counts.invalid) out.push(line(counts.invalid, "פריט אחד דולג כי הוא לא בפורמט הנכון.", "פריטים דולגו כי הם לא בפורמט הנכון."));
  return out;
}
