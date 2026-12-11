/**
 * Device-local choices of the trip summary, kept in localStorage per trip_id until there is a
 * column for them (no migration in this change):
 *  - the hero photo: only the chosen recommendation's id. The Google photo itself is fetched on
 *    demand each time and never stored (AGENTS: Google media is never persisted).
 *  - "לא נספר": stop / expense ids the user said they did not visit (review screen ✗ for an
 *    item without a recommendation; a recommendation gets status "skipped" instead).
 * Pure parse / update rules first, then thin storage wrappers that never throw.
 */
import type { LocalExclusions } from "./trip-visits";

export const SUMMARY_LOCAL_KEY = "travelway.summary.v1";

export type TripLocal = { heroRecId: string | null; stops: string[]; expenses: string[] };
export type SummaryLocal = Record<string, TripLocal>;

const EMPTY: TripLocal = { heroRecId: null, stops: [], expenses: [] };
const ids = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 64))] : []);

export function parseSummaryLocal(raw: string | null): SummaryLocal {
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: SummaryLocal = {};
    for (const [trip, t] of Object.entries(v as Record<string, unknown>)) {
      if (!t || typeof t !== "object") continue;
      const o = t as Record<string, unknown>;
      out[trip] = {
        heroRecId: typeof o.heroRecId === "string" && o.heroRecId ? o.heroRecId : null,
        stops: ids(o.stops),
        expenses: ids(o.expenses),
      };
    }
    return out;
  } catch {
    return {};
  }
}

export function tripLocal(all: SummaryLocal, tripId: string | null | undefined): TripLocal {
  return (tripId && all[tripId]) || EMPTY;
}

export function withHero(all: SummaryLocal, tripId: string, recId: string | null): SummaryLocal {
  return { ...all, [tripId]: { ...tripLocal(all, tripId), heroRecId: recId } };
}

/** Adds (excluded = true) or removes a stop / expense from "לא נספר". */
export function withExcluded(all: SummaryLocal, tripId: string, kind: "stops" | "expenses", id: string, excluded: boolean): SummaryLocal {
  const cur = tripLocal(all, tripId);
  const list = cur[kind].filter((x) => x !== id);
  if (excluded) list.push(id);
  return { ...all, [tripId]: { ...cur, [kind]: list } };
}

export function exclusionsOf(t: TripLocal): LocalExclusions {
  return { stops: new Set(t.stops), expenses: new Set(t.expenses) };
}

// ---------------------------------------------------------------- storage

const listeners = new Set<() => void>();

export function readSummaryLocal(): SummaryLocal {
  try {
    return parseSummaryLocal(typeof localStorage === "undefined" ? null : localStorage.getItem(SUMMARY_LOCAL_KEY));
  } catch {
    return {};
  }
}

export function writeSummaryLocal(update: (all: SummaryLocal) => SummaryLocal): void {
  try {
    localStorage.setItem(SUMMARY_LOCAL_KEY, JSON.stringify(update(readSummaryLocal())));
  } catch {
    /* storage full or blocked: the choice lasts for this page only */
  }
  listeners.forEach((l) => l());
}

export function subscribeSummaryLocal(l: () => void): () => void {
  listeners.add(l);
  const onStorage = (e: StorageEvent) => e.key === SUMMARY_LOCAL_KEY && l();
  if (typeof window !== "undefined") window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    if (typeof window !== "undefined") window.removeEventListener("storage", onStorage);
  };
}
