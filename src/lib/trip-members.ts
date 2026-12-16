/**
 * Members of a trip, as the settings card shows them. The app reads no emails or names: the owner
 * is "בעל הטיול", the others are numbered in joining order (the order of shared_user_ids, which
 * claim_share appends to) with the last four characters of their id, so two people stay
 * distinguishable after a removal renumbers the list. Pure, no React.
 */
export type TripMembersInput = { owner_id: string | null; shared_user_ids: string[] | null };

export type TripMember = {
  id: string;
  /** 1-based joining order among the non-owner members. */
  n: number;
  /** Last four characters of the id (no dashes). */
  suffix: string;
  label: string;
  isMe: boolean;
};

export type TripMemberList = {
  owner: { id: string; isMe: boolean } | null;
  members: TripMember[];
};

export function idSuffix(id: string): string {
  return id.replace(/-/g, "").slice(-4);
}

export function buildMemberList(trip: TripMembersInput, myId: string | null | undefined): TripMemberList {
  const ownerId = trip.owner_id || null;
  const seen = new Set<string>();
  const members: TripMember[] = [];
  for (const id of Array.isArray(trip.shared_user_ids) ? trip.shared_user_ids : []) {
    if (typeof id !== "string" || !id || id === ownerId || seen.has(id)) continue;
    seen.add(id);
    const n = members.length + 1;
    const suffix = idSuffix(id);
    members.push({ id, n, suffix, label: `משתתף ${n} · …${suffix}`, isMe: !!myId && id === myId });
  }
  return { owner: ownerId ? { id: ownerId, isMe: !!myId && ownerId === myId } : null, members };
}

type TripRef = { id: string };

/**
 * After this device's user left `leftId`: if it was the active trip, move to the next remaining
 * trip, or reset when none is left. Same rule as deleting the active trip.
 */
export function afterLeave(
  allTrips: readonly TripRef[],
  leftId: string,
  activeId: string | null,
): { nextActiveId: string | null; changeActive: boolean; destination: "/" | "/onboarding" } {
  const remaining = allTrips.filter((t) => t.id !== leftId);
  return {
    nextActiveId: leftId === activeId ? remaining[0]?.id ?? null : activeId,
    changeActive: leftId === activeId,
    destination: remaining.length === 0 ? "/onboarding" : "/",
  };
}

type ErrorLike = { code?: unknown; message?: unknown } | null | undefined;

/** Hebrew message for an error from leave_trip / remove_trip_member (or a network failure). */
export function membershipErrorMessage(err: ErrorLike, fallback: string): string {
  const code = typeof err?.code === "string" ? err.code : "";
  const message = typeof err?.message === "string" ? err.message : "";
  if (code === "28000") return "יש להתחבר מחדש ולנסות שוב";
  if (code === "22023") return "אי אפשר להסיר את בעל הטיול";
  if (code === "P0002") return "המשתתף כבר אינו בטיול";
  if (code === "42501") {
    if (message.includes("owner cannot leave")) return "בעל הטיול לא יכול לעזוב. אפשר למחוק את הטיול";
    if (message.includes("only the trip owner")) return "רק בעל הטיול יכול להסיר משתתפים";
    return "אינך משתתף בטיול הזה";
  }
  if (/failed to fetch|network|load failed/i.test(message)) return "אין חיבור. נסו שוב כשיש רשת";
  return fallback;
}
