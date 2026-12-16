// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { afterLeave, buildMemberList, idSuffix, membershipErrorMessage } from "./trip-members";

const A = "aaaaaaaa-0000-4000-8000-00000000a3f9";
const B = "bbbbbbbb-0000-4000-8000-00000000b001";
const C = "cccccccc-0000-4000-8000-00000000c002";

describe("buildMemberList", () => {
  test("owner first, members numbered in joining order with the id's last four characters", () => {
    const l = buildMemberList({ owner_id: A, shared_user_ids: [B, C] }, C);
    expect(l.owner).toEqual({ id: A, isMe: false });
    expect(l.members.map((m) => m.label)).toEqual(["משתתף 1 · …b001", "משתתף 2 · …c002"]);
    expect(l.members.map((m) => m.isMe)).toEqual([false, true]);
  });
  test("'you' is marked on the owner row for the owner", () => {
    expect(buildMemberList({ owner_id: A, shared_user_ids: [] }, A).owner.isMe).toBe(true);
  });
  test("the numbering follows the list, so a removal renumbers; the suffix keeps people apart", () => {
    const l = buildMemberList({ owner_id: A, shared_user_ids: [C] }, null);
    expect(l.members[0].label).toBe("משתתף 1 · …c002");
  });
  test("duplicates, the owner's own id, blanks and null lists are ignored", () => {
    expect(buildMemberList({ owner_id: A, shared_user_ids: [B, B, A, "", null] }, B).members.length).toBe(1);
    expect(buildMemberList({ owner_id: A, shared_user_ids: null }, B).members).toEqual([]);
    expect(buildMemberList({ owner_id: null, shared_user_ids: [B] }, B).owner).toBeNull();
  });
  test("no name or email is read or shown: only labels, numbers and id suffixes", () => {
    const l = buildMemberList({ owner_id: A, shared_user_ids: [B] }, null);
    expect(JSON.stringify(l)).not.toMatch(/@/);
    expect(idSuffix(B)).toBe("b001");
  });
});

describe("afterLeave", () => {
  const trips = [{ id: "t1" }, { id: "t2" }, { id: "t3" }];
  test("leaving the active trip moves to the next remaining one", () => {
    expect(afterLeave(trips, "t1", "t1")).toEqual({ nextActiveId: "t2", changeActive: true, destination: "/" });
  });
  test("leaving the only trip resets and goes to onboarding", () => {
    expect(afterLeave([{ id: "t1" }], "t1", "t1")).toEqual({ nextActiveId: null, changeActive: true, destination: "/onboarding" });
  });
  test("leaving a non-active trip keeps the active one", () => {
    expect(afterLeave(trips, "t2", "t1")).toEqual({ nextActiveId: "t1", changeActive: false, destination: "/" });
  });
});

describe("membershipErrorMessage", () => {
  test("server errors map to Hebrew", () => {
    expect(membershipErrorMessage({ code: "42501", message: "the owner cannot leave the trip; delete it instead" }, "x")).toContain("בעל הטיול לא יכול לעזוב");
    expect(membershipErrorMessage({ code: "42501", message: "only the trip owner can remove members" }, "x")).toContain("רק בעל הטיול");
    expect(membershipErrorMessage({ code: "42501", message: "not a member of this trip" }, "x")).toBe("אינך משתתף בטיול הזה");
    expect(membershipErrorMessage({ code: "22023", message: "" }, "x")).toContain("בעל הטיול");
    expect(membershipErrorMessage({ code: "P0002", message: "" }, "x")).toContain("כבר אינו");
    expect(membershipErrorMessage({ code: "28000", message: "" }, "x")).toContain("להתחבר");
  });
  test("network and unknown errors: a Hebrew message, never raw English", () => {
    expect(membershipErrorMessage({ message: "TypeError: Failed to fetch" }, "העזיבה נכשלה")).toContain("אין חיבור");
    expect(membershipErrorMessage({ code: "XX000", message: "internal boom" }, "העזיבה נכשלה")).toBe("העזיבה נכשלה");
    expect(membershipErrorMessage(null, "העזיבה נכשלה")).toBe("העזיבה נכשלה");
  });
});
