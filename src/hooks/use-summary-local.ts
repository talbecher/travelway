import { useCallback, useMemo, useSyncExternalStore } from "react";
import {
  exclusionsOf,
  readSummaryLocal,
  subscribeSummaryLocal,
  tripLocal,
  withExcluded,
  withHero,
  writeSummaryLocal,
  SUMMARY_LOCAL_KEY,
  type TripLocal,
} from "@/lib/summary-local";
import type { LocalExclusions } from "@/lib/trip-visits";

const snapshot = () => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(SUMMARY_LOCAL_KEY);
  } catch {
    return null;
  }
};

/** This device's summary choices for one trip (hero photo id, "לא נספר"), live across tabs. */
export function useSummaryLocal(tripId: string | null | undefined): {
  local: TripLocal;
  excluded: LocalExclusions;
  setHero: (recId: string | null) => void;
  setExcluded: (kind: "stops" | "expenses", ids: readonly string[], excluded: boolean) => void;
} {
  const raw = useSyncExternalStore(subscribeSummaryLocal, snapshot, () => null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- raw is the storage version
  const local = useMemo(() => tripLocal(readSummaryLocal(), tripId), [raw, tripId]);
  const excluded = useMemo(() => exclusionsOf(local), [local]);
  const setHero = useCallback((recId: string | null) => {
    if (tripId) writeSummaryLocal((all) => withHero(all, tripId, recId));
  }, [tripId]);
  const setExcluded = useCallback((kind: "stops" | "expenses", ids: readonly string[], on: boolean) => {
    if (tripId) writeSummaryLocal((all) => ids.reduce((acc, id) => withExcluded(acc, tripId, kind, id, on), all));
  }, [tripId]);
  return { local, excluded, setHero, setExcluded };
}
