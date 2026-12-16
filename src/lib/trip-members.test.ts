// @ts-nocheck -- bun:test types are not installed; no new dependency needed.
import { describe, expect, test } from "bun:test";
import { afterLeave, buildMemberList, cleanDisplayName, idSuffix, membershipErrorMessage, namesById, ownerLabel } from "./trip-members";

const A = "aaaaaaaa-0000-4000-8000-00000000a3f9";
const B = "bbbbbbbb-0000-4000-8000-00000000b001";
const C = "cccccccc-0000-4000-8000-00000000c002";

describe("buildMemberList", () => {
  test("owner first, members numbered in joining order with the id's last four characters", () => {
    const l = buildMemberList({ owner_id: A, shared_user_ids: [B, C] }, C);
    expect(l.owner).toEqual({ id: A, isMe: false, label: "בעל הטיול" });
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

describe("names from get_trip_members", () => {
  const names = { [A]: "Alice", [B]: "Bob" };
  test("owner: 'name (בעל הטיול)', plus '(אתה)' is added by the row for me", () => {
    expect(buildMemberList({ owner_id: A, shared_user_ids: [B] }, B, names).owner).toEqual({
      id: A, isMe: false, label: "Alice (בעל הטיול)",
    });
    expect(buildMemberList({ owner_id: A, shared_user_ids: [] }, A, names).owner).toEqual({
      id: A, isMe: true, label: "Alice (בעל הטיול)",
    });
  });
  test("a member with a name shows the name; one without keeps 'משתתף N · …xxxx'", () => {
    const l = buildMemberList({ owner_id: A, shared_user_ids: [B, C] }, null, names);
    expect(l.members.map((m) => m.label)).toEqual(["Bob", "משתתף 2 · …c002"]);
  });
  test("no names at all: the existing labels", () => {
    const l = buildMemberList({ owner_id: A, shared_user_ids: [B] }, null);
    expect(l.owner.label).toBe("בעל הטיול");
    expect(l.members[0].label).toBe("משתתף 1 · …b001");
  });
  test("ownerLabel without a name", () => {
    expect(ownerLabel(null)).toBe("בעל הטיול");
    expect(ownerLabel("")).toBe("בעל הטיול");
  });
  test("cleanDisplayName trims, flattens control characters, caps at 80, rejects blanks and non-strings", () => {
    expect(cleanDisplayName("  Dana \n Levi  ")).toBe("Dana Levi");
    expect(cleanDisplayName("x".repeat(200))?.length).toBe(80);
    expect(cleanDisplayName("   ")).toBeNull();
    expect(cleanDisplayName(null)).toBeNull();
    expect(cleanDisplayName(5)).toBeNull();
  });
  test("namesById keeps only rows with an id and a usable name", () => {
    expect(
      namesById([
        { user_id: A, display_name: " Alice " },
        { user_id: B, display_name: null },
        { user_id: C, display_name: "  " },
        { display_name: "no id" },
      ]),
    ).toEqual({ [A]: "Alice" });
    expect(namesById(null)).toEqual({});
  });
  test("an email-like name is never invented: only display_name is read", () => {
    const out = namesById([{ user_id: A, display_name: "Alice", email: "a@x.com", avatar_url: "u" }]);
    expect(JSON.stringify(out)).not.toMatch(/@|avatar/);
  });
});
