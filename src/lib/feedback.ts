import { LEGAL_CONTACT_EMAIL } from "@/lib/legal";

export const FEEDBACK_SUBJECT = "משוב על TravelWay";
const MAX_UA = 300;

export type FeedbackContext = {
  /** location.pathname; ids and tokens are masked, query and hash are never read. */
  pathname: string;
  userAgent: string;
  /** Opened as an installed app (display-mode: standalone / navigator.standalone). */
  standalone: boolean;
};

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;

/**
 * The page the user is on, without anything that identifies a trip or a person: UUID segments
 * (days, proposals) become ":id", an invitation link /join/<token> becomes /join/:token, and a
 * query string or hash is dropped.
 */
export function feedbackPath(pathname: string): string {
  const base = (pathname || "/").split(/[?#]/)[0] || "/";
  return base
    .replace(/^\/join\/[^/]+/, "/join/:token")
    .replace(UUID, ":id")
    .slice(0, 120);
}

/** Mail body: an empty line to write in, then technical details only (no user, trip or trip content). */
export function buildFeedbackBody(ctx: FeedbackContext): string {
  return [
    "",
    "",
    "---",
    "פרטים טכניים (אפשר למחוק):",
    `דף: ${feedbackPath(ctx.pathname)}`,
    `דפדפן/מכשיר: ${(ctx.userAgent || "לא ידוע").slice(0, MAX_UA)}`,
    `מותקן כאפליקציה: ${ctx.standalone ? "כן" : "לא"}`,
  ].join("\n");
}

/** mailto link to the contact address with the subject and body above. */
export function buildFeedbackMailto(ctx: FeedbackContext, email: string = LEGAL_CONTACT_EMAIL): string {
  const q = `subject=${encodeURIComponent(FEEDBACK_SUBJECT)}&body=${encodeURIComponent(buildFeedbackBody(ctx))}`;
  return `mailto:${email}?${q}`;
}
