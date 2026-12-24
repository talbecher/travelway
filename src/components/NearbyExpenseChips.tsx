import { useMemo } from "react";
import { RefreshCw } from "lucide-react";
import { useNearbyPlaces } from "@/hooks/use-nearby-places";
import type { LatLng } from "@/lib/coords";
import { buildNearbyChips, nearbyDistanceLabel, type NearbyChip, type NearbySavedRec } from "@/lib/nearby-expense";

export type NearbyPick = NearbyChip | { kind: "here"; key: "here"; point: LatLng };

/**
 * "לידך עכשיו": saved recs near the user (⭐), Google places nearby and the current position.
 * Reads the position on open only when permission is already granted; otherwise one chip asks.
 * Google is called once per opening (or on "רענן"), never offline; failures show no error.
 */
export function NearbyExpenseChips({
  recs,
  selectedKey,
  onPick,
}: {
  recs: NearbySavedRec[];
  selectedKey: string | null;
  onPick: (pick: NearbyPick) => void;
}) {
  const { geo, pos, google, locate } = useNearbyPlaces({ autoGoogle: true });

  const chips = useMemo(
    () => (pos ? buildNearbyChips({ user: pos, recs, google }) : []),
    [pos, recs, google],
  );

  const chipBase =
    "flex min-h-11 max-w-[13rem] shrink-0 flex-col items-start justify-center rounded-full border px-3 py-1 text-start text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const chipTone = (key: string) =>
    selectedKey === key
      ? "border-primary bg-primary/10 text-foreground"
      : "border-border bg-background text-foreground";

  return (
    <div className="space-y-1 px-3 py-2" data-testid="nearby-expense">
      <div className="mr-8 flex min-h-6 items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">לידך עכשיו</span>
        {geo === "ready" && (
          <button
            type="button"
            onClick={() => locate(true)}
            className="-my-2 flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-full px-2 text-xs text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
            aria-label="רענן מקומות לידך"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            רענן
          </button>
        )}
      </div>
      <div className="mr-8 -mb-1 flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none]" role="group" aria-label="מקומות לידך">
        {geo === "checking" || geo === "locating" ? (
          <span className="flex min-h-11 items-center text-xs text-muted-foreground">מאתר מיקום…</span>
        ) : geo === "ask" ? (
          <button type="button" onClick={() => locate(false)} className={`${chipBase} ${chipTone("ask")}`}>
            📍 הצע לפי המיקום שלי
          </button>
        ) : geo === "denied" ? (
          <span className="flex min-h-11 items-center text-xs text-muted-foreground">אין הרשאת מיקום</span>
        ) : (
          <>
            {chips.map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => onPick(c)}
                aria-pressed={selectedKey === c.key}
                className={`${chipBase} ${chipTone(c.key)}`}
              >
                <span className="max-w-full truncate font-medium">
                  {c.kind === "saved" ? "⭐ " : ""}
                  {c.name}
                </span>
                <span className="max-w-full truncate text-[11px] text-muted-foreground">
                  {c.kind === "google" && c.typeLabel ? `${c.typeLabel} · ` : ""}
                  {nearbyDistanceLabel(c.distanceM)}
                </span>
              </button>
            ))}
            {pos && (
              <button
                type="button"
                onClick={() => onPick({ kind: "here", key: "here", point: pos })}
                aria-pressed={selectedKey === "here"}
                className={`${chipBase} ${chipTone("here")}`}
              >
                <span className="font-medium">📍 המיקום הנוכחי</span>
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
