export type TodayStopInput = {
  id: string;
  time_of_day: string | null;
  display_order?: number | null;
};

export type TodayStop<T> = { entry: T; position: number; past: boolean };

/** Current time as "HH:MM" (device clock), the form every helper here compares against. */
export function hhmmOf(d: Date): string {
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * Today's stops in itinerary order (display_order; ties keep the loaded order), with the two
 * time anchors: `reached` — the latest timed stop whose time has come (the current activity),
 * and `next` — the earliest timed stop still ahead. Positions index into `ordered`.
 * Times are compared as HH:MM; equal times keep itinerary order. `isNav` limits which entries can
 * be an anchor (default: all).
 */
export function todayTimeAnchors<T extends TodayStopInput>(
  entries: T[],
  currentHHMM: string,
  isNav: (entry: T) => boolean = () => true,
): { ordered: T[]; reached: number | null; next: number | null } {
  const ordered = entries
    .map((entry, index) => ({ entry, index }))
    .sort(
      (a, b) => (a.entry.display_order ?? 0) - (b.entry.display_order ?? 0) || a.index - b.index,
    )
    .map(({ entry }) => entry);
  const hhmm = (e: T) => (e.time_of_day ?? "").slice(0, 5);
  const timed = ordered
    .map((entry, position) => ({ entry, position }))
    .filter(({ entry }) => entry.time_of_day && isNav(entry))
    .sort((a, b) => hhmm(a.entry).localeCompare(hhmm(b.entry)) || a.position - b.position);
  const reached =
    [...timed].reverse().find(({ entry }) => hhmm(entry) <= currentHHMM)?.position ?? null;
  const next = timed.find(({ entry }) => hhmm(entry) > currentHHMM)?.position ?? null;
  return { ordered, reached, next };
}

/**
 * All of today's stops in itinerary order (display_order; ties keep the loaded order).
 * A timed stop is "past" once its time has been reached, except the latest reached one,
 * which is the current activity (same rule as the Live Now card). Untimed stops are never past.
 * Nothing is hidden or reordered by time.
 */
export function todayStopsTimeline<T extends TodayStopInput>(
  entries: T[],
  currentHHMM: string,
): TodayStop<T>[] {
  const { ordered, reached } = todayTimeAnchors(entries, currentHHMM);
  return ordered.map((entry, position) => ({
    entry,
    position,
    past: !!entry.time_of_day && (entry.time_of_day ?? "").slice(0, 5) <= currentHHMM && position !== reached,
  }));
}

export type TodayCardRow<T> = {
  entry: T;
  position: number;
  label?: string;
  /** The upcoming activity (emphasized). */
  next?: boolean;
};

/** Most side lines ("גם בשעה זו") the home card shows; the rest are counted in `asidesMore`. */
export const MAX_CARD_ASIDES = 3;

/**
 * What the home "היום שלכם" card shows. Only navigable stops (`isNav`, default: all) are rows.
 * With times: the current activity (reached) and the next one, chosen among the navigable timed
 * stops. Without any navigable time: the first three navigable stops. Entries that are not
 * navigable (notes, transport without a location, places without one) are never rows; the ones
 * that fall in the same window (from the current stop to the next, by time or itinerary position;
 * all of them when no stop has a time) come back as `asides`, capped at MAX_CARD_ASIDES.
 * `remainingAfter` counts the navigable stops that come after the shown next activity in
 * itinerary order (untimed ones included) — or after the last shown stop when there is no next —
 * not counting a shown stop. Positions index into `ordered` (the full itinerary order).
 */
export function todayCardPlan<T extends TodayStopInput>(
  entries: T[],
  currentHHMM: string,
  isNav: (entry: T) => boolean = () => true,
): {
  ordered: T[];
  reached: number | null;
  next: number | null;
  rows: TodayCardRow<T>[];
  remainingAfter: number;
  asides: { entry: T; position: number }[];
  asidesMore: number;
} {
  const { ordered, reached, next } = todayTimeAnchors(entries, currentHHMM, isNav);
  const hhmm = (e: T) => (e.time_of_day ?? "").slice(0, 5);
  const located = ordered.map((entry, position) => ({ entry, position })).filter(({ entry }) => isNav(entry));
  const hasTimes = reached != null || next != null;
  const rows: TodayCardRow<T>[] = hasTimes
    ? [
        ...(reached != null
          ? [{ entry: ordered[reached], position: reached, label: next != null ? "האחרונה ששעתה הגיעה" : "הפעילות האחרונה בתכנון" }]
          : []),
        ...(next != null
          ? [{ entry: ordered[next], position: next, label: reached != null ? "הפעילות הבאה" : "מתחילים ב…", next: true }]
          : []),
      ]
    : located.slice(0, 3).map(({ entry, position }) => ({ entry, position }));
  const anchor = next ?? rows[rows.length - 1]?.position ?? -1;
  const shown = new Set(rows.map((r) => r.position));
  let remainingAfter = 0;
  for (const { position } of located) if (position > anchor && !shown.has(position)) remainingAfter++;

  // Side lines: not navigable, inside the window from the current stop to the next one.
  const lowTime = reached != null ? hhmm(ordered[reached]) : currentHHMM;
  const highTime = next != null ? hhmm(ordered[next]) : null;
  const lowPos = reached ?? -1;
  const highPos = next ?? ordered.length;
  const inWindow = (entry: T, position: number) => {
    if (!hasTimes) return true;
    if (entry.time_of_day) return hhmm(entry) >= lowTime && (highTime == null || hhmm(entry) <= highTime);
    return position >= lowPos && position <= highPos;
  };
  const allAsides = ordered
    .map((entry, position) => ({ entry, position }))
    .filter(({ entry, position }) => !isNav(entry) && inWindow(entry, position));
  return {
    ordered,
    reached,
    next,
    rows,
    remainingAfter,
    asides: allAsides.slice(0, MAX_CARD_ASIDES),
    asidesMore: Math.max(0, allAsides.length - MAX_CARD_ASIDES),
  };
}

/** "ועוד …" line under the card; null when nothing follows. */
export function remainingStopsLabel(n: number): string | null {
  if (n <= 0) return null;
  return n === 1 ? "ועוד תחנה אחת בהמשך היום" : `ועוד ${n} תחנות בהמשך היום`;
}

export type TodayStopStates = {
  /** The current activity (the latest reached stop); null before the first one. */
  currentId: string | null;
  /** The next activity; null after the last one. */
  nextId: string | null;
  /**
   * Timed entries behind the current stop. Untimed entries are never past, and neither is a note
   * whose time came after the current stop's (the home card's "גם בשעה זו").
   */
  pastIds: Set<string>;
};

/**
 * Today's current / next / past stops for the day screen (list and map). Current and next are the
 * same anchors the home card shows (`todayCardPlan`), so pass the same `isNav` (isNavigable).
 */
export function todayStopStates<T extends TodayStopInput>(
  entries: T[],
  currentHHMM: string,
  isNav: (entry: T) => boolean = () => true,
): TodayStopStates {
  const { ordered, reached, next } = todayTimeAnchors(entries, currentHHMM, isNav);
  const currentId = reached != null ? ordered[reached].id : null;
  const pastIds = new Set<string>();
  const hhmm = (e: T) => (e.time_of_day ?? "").slice(0, 5);
  ordered.forEach((entry, position) => {
    const time = hhmm(entry);
    if (!time || time > currentHHMM || position === reached) return;
    const currentTime = reached != null ? hhmm(ordered[reached]) : null;
    if (currentTime == null || time < currentTime || (time === currentTime && position < reached!)) pastIds.add(entry.id);
  });
  return { currentId, nextId: next != null ? ordered[next].id : null, pastIds };
}

/** "בעוד 40 דק׳" / "בעוד 1:20 שע׳" until a stop's time today; null when it is not ahead or not valid. */
export function untilLabel(time: string | null | undefined, currentHHMM: string): string | null {
  const minutes = (v: string | null | undefined) => {
    const m = /^(\d{2}):(\d{2})/.exec(v ?? "");
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const at = minutes(time);
  const now = minutes(currentHHMM);
  if (at == null || now == null || at <= now) return null;
  const left = at - now;
  return left < 60 ? `בעוד ${left} דק׳` : `בעוד ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} שע׳`;
}
