// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { buildFeedbackBody, buildFeedbackMailto, feedbackPath, FEEDBACK_SUBJECT } from "./feedback";
import { LEGAL_CONTACT_EMAIL } from "./legal";

const ctx = { pathname: "/budget", userAgent: "Mozilla/5.0 (iPhone) Safari", standalone: true };

describe("buildFeedbackMailto", () => {
  test("goes to the contact address with the subject and an encoded body", () => {
    const url = buildFeedbackMailto(ctx);
    expect(url.startsWith(`mailto:${LEGAL_CONTACT_EMAIL}?subject=`)).toBe(true);
    const params = new URLSearchParams(url.slice(url.indexOf("?") + 1));
    expect(params.get("subject")).toBe(FEEDBACK_SUBJECT);
    expect(params.get("subject")).toBe("משוב על TravelWay");
    expect(params.get("body")).toBe(buildFeedbackBody(ctx));
    expect(url).not.toContain("\n");
    expect(url).not.toContain(" ");
  });
  test("body: a blank line to write in, then only technical details", () => {
    const body = buildFeedbackBody(ctx);
    expect(body.startsWith("\n\n---")).toBe(true);
    expect(body).toContain("דף: /budget");
    expect(body).toContain("Mozilla/5.0 (iPhone) Safari");
    expect(body).toContain("מותקן כאפליקציה: כן");
    expect(buildFeedbackBody({ ...ctx, standalone: false })).toContain("מותקן כאפליקציה: לא");
  });
  test("a custom address is used as given", () => {
    expect(buildFeedbackMailto(ctx, "a@b.co").startsWith("mailto:a@b.co?")).toBe(true);
  });
  test("an overlong user agent is cut", () => {
    expect(buildFeedbackBody({ ...ctx, userAgent: "x".repeat(2000) }).length).toBeLessThan(500);
  });
});

describe("feedbackPath never carries an id or a token", () => {
  test("uuids and invitation tokens are masked; query and hash dropped", () => {
    expect(feedbackPath("/itinerary/0b6f0f3e-7a11-4c0e-9a55-2f3f4a8d9c10")).toBe("/itinerary/:id");
    expect(feedbackPath("/day-proposals/0B6F0F3E-7A11-4C0E-9A55-2F3F4A8D9C10")).toBe("/day-proposals/:id");
    expect(feedbackPath("/join/0123456789abcdef0123456789abcdef")).toBe("/join/:token");
    expect(feedbackPath("/budget?trip=secret#x")).toBe("/budget");
    expect(feedbackPath("")).toBe("/");
  });
  test("the mail contains no uuid or invitation token for such pages", () => {
    const body = buildFeedbackBody({ ...ctx, pathname: "/join/0123456789abcdef0123456789abcdef" });
    expect(body).not.toContain("0123456789abcdef");
    const b2 = buildFeedbackBody({ ...ctx, pathname: "/itinerary/0b6f0f3e-7a11-4c0e-9a55-2f3f4a8d9c10" });
    expect(b2).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/i);
  });
});
