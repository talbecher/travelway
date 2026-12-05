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
 * Times are compared as HH:MM; equal times keep itinerary order.
 */
export function todayTimeAnchors<T extends TodayStopInput>(
  entries: T[],
  currentHHMM: string,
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
    .filter(({ entry }) => entry.time_of_day)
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

/**
 * What the home "היום שלכם" card shows. With times: the current activity (reached) and the next
 * one. Without any time: the first three stops. `remainingAfter` counts the stops that come after
 * the shown next activity in itinerary order (untimed ones included) — or after the last shown
 * stop when there is no next — not counting a shown stop.
 */
export function todayCardPlan<T extends TodayStopInput>(
  entries: T[],
  currentHHMM: string,
): { ordered: T[]; reached: number | null; next: number | null; rows: TodayCardRow<T>[]; remainingAfter: number } {
  const { ordered, reached, next } = todayTimeAnchors(entries, currentHHMM);
  const hasTimes = ordered.some((e) => e.time_of_day);
  const rows: TodayCardRow<T>[] = hasTimes
    ? [
        ...(reached != null
          ? [{ entry: ordered[reached], position: reached, label: next != null ? "האחרונה ששעתה הגיעה" : "הפעילות האחרונה בתכנון" }]
          : []),
        ...(next != null
          ? [{ entry: ordered[next], position: next, label: reached != null ? "הפעילות הבאה" : "מתחילים ב…", next: true }]
          : []),
      ]
    : ordered.slice(0, 3).map((entry, position) => ({ entry, position }));
  const anchor = next ?? rows[rows.length - 1]?.position ?? -1;
  const shown = new Set(rows.map((r) => r.position));
  let remainingAfter = 0;
  for (let p = anchor + 1; p < ordered.length; p++) if (!shown.has(p)) remainingAfter++;
  return { ordered, reached, next, rows, remainingAfter };
}

/** "ועוד …" line under the card; null when nothing follows. */
export function remainingStopsLabel(n: number): string | null {
  if (n <= 0) return null;
  return n === 1 ? "ועוד תחנה אחת בהמשך היום" : `ועוד ${n} תחנות בהמשך היום`;
}

/**
 * The day screen's "now" stop: the same current activity (`reached`) the home card shows.
 * Null before the first timed stop (and on a day without times) — nothing to scroll to;
 * after the last one it is the last timed stop.
 */
export function todayCurrentStopId<T extends TodayStopInput>(entries: T[], currentHHMM: string): string | null {
  const { ordered, reached } = todayTimeAnchors(entries, currentHHMM);
  return reached != null ? ordered[reached].id : null;
}
