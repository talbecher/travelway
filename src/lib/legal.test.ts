// @ts-ignore -- matches the existing dependency-free bun test suite.
import { describe, expect, it } from "bun:test";
import { isPublicLegalPath, LEGAL_CONTACT_EMAIL } from "./legal";

describe("isPublicLegalPath", () => {
  it("opens only the two legal pages, with or without a trailing slash", () => {
    expect(isPublicLegalPath("/privacy")).toBe(true);
    expect(isPublicLegalPath("/terms")).toBe(true);
    expect(isPublicLegalPath("/terms/")).toBe(true);
  });
  it("keeps every other route behind the gate", () => {
    for (const p of ["/", "/budget", "/privacy/x", "/privacy-policy", "/join/abc", "/ai-access"])
      expect(isPublicLegalPath(p)).toBe(false);
  });
  it("has a contact email", () => {
    expect(LEGAL_CONTACT_EMAIL).toContain("@");
  });
});
