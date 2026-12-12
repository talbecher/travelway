/**
 * "פרומפט ל-AI" of "הפכו את הטיול לסרטון": instead of asking a chat to make the video, it asks
 * for help fitting the attached photos and clips into the chosen reel plan (trip-reel-plan.ts):
 * the best media per slot and why, and better captions and hook. Pure and read-only; no money,
 * no people's names and no ids. Unit-tested in trip-video-prompt.test.ts.
 */
import { dayCountLabel, type TripSummary } from "./trip-summary";
import { planText, type ReelPlan } from "./trip-reel-plan";

export type VideoTool = "chatgpt" | "claude" | "gemini";

export const VIDEO_TOOLS: ReadonlyArray<{ id: VideoTool; label: string; url: string }> = [
  { id: "chatgpt", label: "ChatGPT", url: "https://chatgpt.com" },
  { id: "claude", label: "Claude", url: "https://claude.ai/new" },
  { id: "gemini", label: "Gemini", url: "https://gemini.google.com" },
];

export const PROMPT_ASK =
  "צירפתי תמונות וקליפים מהטיול. עזור לי לשבץ אותם בתוכנית הרילס הזו: לכל סלוט, איזו מדיה מתאימה הכי טוב ולמה, והצע שיפורים לכיתובים ולהוק.";

/** "05.11.2026 עד 16.11.2026": no dash range, so RTL chat text keeps the order. "" without dates. */
export function promptDates(start: string | null, end: string | null): string {
  const d = (iso: string | null) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? "");
    return m ? `${m[3]}.${m[2]}.${m[1]}` : null;
  };
  const a = d(start), b = d(end);
  return a && b ? `${a} עד ${b}` : "";
}

/** The prompt for the chosen plan. `tool` only picks the chat that opens; the text is the same. */
export function buildVideoPrompt(summary: TripSummary, plan: ReelPlan, _tool: VideoTool = "chatgpt"): string {
  const days = summary.phase === "during" ? summary.daysCounted : summary.tripDays;
  const dates = promptDates(summary.start, summary.end);
  const about = [
    summary.title,
    summary.destination,
    dates,
    dayCountLabel(days),
    summary.cities.length > 0 ? `ערים: ${summary.cities.map((c) => c.name).join(" ← ")}` : null,
  ].filter(Boolean);
  return [
    PROMPT_ASK,
    "",
    `🧳 הטיול: ${about.join(" · ")}`,
    "הרילס ייערך באינסטגרם עם שיר טרנדי וקאט על כל ביט. כיתובים על המסך בעברית, עד 5 מילים.",
    "ענה לפי מספרי הסלוטים: מדיה מומלצת, למה, וכיתוב משופר אם יש. בסוף: הוק מומלץ ושיפור לכיתוב הפוסט.",
    "",
    planText(plan),
  ].join("\n");
}
