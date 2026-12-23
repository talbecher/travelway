import type { TodayStopStates } from "./today-stops";

/**
 * What the day map draws: each located stop's role, the line through the stops still ahead, and
 * what the first framing shows. Pure (no Leaflet). Current and next come from `todayStopStates`,
 * so the map, the day list and the home card always agree.
 */

/** "plain": another day, or a day without times — every stop is equal. */
export type MapStopRole = "past" | "now" | "next" | "ahead" | "plain";

export type DayMapPlan = {
  roles: Record<string, MapStopRole>;
  /** Stop ids joined by the line, in order: the current stop, then the ones ahead. */
  line: string[];
  /** How many of the line's first legs (current → next) are emphasized. */
  strongLegs: number;
  /** Stops the first framing shows: the line, or everything when nothing is ahead. */
  focus: string[];
  /** The current stop is the last one with a time today ("האחרונה להיום", as in the list). */
  isLast: boolean;
};

/**
 * `entries` is the whole day in itinerary order (also entries without a location, which only keep
 * the order); `locatedIds` are the ones the map can draw.
 * - Without a current or next stop (`states` null, or no times): all stops are joined in order.
 * - Otherwise a stop is past when todayStopStates says so, or when it has no time and comes before
 *   the current stop. A timed stop still ahead stays ahead wherever it sits in the order.
 */
export function dayMapPlan(
  entries: ReadonlyArray<{ id: string; time_of_day: string | null }>,
  locatedIds: Iterable<string>,
  states: TodayStopStates | null,
): DayMapPlan {
  const located = new Set(locatedIds);
  const ids = entries.filter((e) => located.has(e.id)).map((e) => e.id);
  const roles: Record<string, MapStopRole> = {};
  if (!states || (!states.currentId && !states.nextId)) {
    for (const id of ids) roles[id] = "plain";
    return { roles, line: ids, strongLegs: 0, focus: ids, isLast: false };
  }

  const currentPos = states.currentId ? entries.findIndex((e) => e.id === states.currentId) : -1;
  const ahead: string[] = [];
  entries.forEach((e, pos) => {
    if (!located.has(e.id)) return;
    if (e.id === states.currentId) roles[e.id] = "now";
    else if (e.id === states.nextId) roles[e.id] = "next";
    else if (states.pastIds.has(e.id) || (!e.time_of_day && pos < currentPos)) roles[e.id] = "past";
    else roles[e.id] = "ahead";
    if (roles[e.id] === "next" || roles[e.id] === "ahead") ahead.push(e.id);
  });
  const hasNow = !!states.currentId && located.has(states.currentId);
  const line = hasNow ? [states.currentId!, ...ahead] : ahead;
  const nextAt = states.nextId ? line.indexOf(states.nextId) : -1;
  return {
    roles,
    line,
    strongLegs: hasNow && nextAt > 0 ? nextAt : 0,
    focus: line.length > 0 ? line : ids,
    isLast: !!states.currentId && !states.nextId,
  };
}
