import { useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { LogOut, UserMinus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { assertOnline } from "@/hooks/use-online";
import { clearActiveTripId, getActiveTripId, setActiveTripId } from "@/lib/constants";
import { afterLeave, buildMemberList, membershipErrorMessage, namesById, type TripMembersInput } from "@/lib/trip-members";

type TripRef = TripMembersInput & { id: string; title: string };

/** "בעל הטיול" and the participants. The owner can remove a participant (remove_trip_member). */
export function TripMembers({ trip, userId }: { trip: TripRef; userId: string | undefined }) {
  const qc = useQueryClient();
  const idsKey = (trip.shared_user_ids ?? []).join(",");
  // Names are optional: while loading, or if the call fails, the numbered labels are shown.
  const namesQuery = useQuery({
    queryKey: ["trip-member-names", trip.id, trip.owner_id, idsKey],
    enabled: !!userId,
    staleTime: 5 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_trip_members", { _trip_id: trip.id });
      if (error) throw error;
      return namesById(data);
    },
  });
  const list = buildMemberList(trip, userId, namesQuery.data ?? {});
  const iAmOwner = !!userId && trip.owner_id === userId;

  const remove = useMutation({
    mutationFn: async (memberId: string) => {
      const { error } = await supabase.rpc("remove_trip_member", { _trip_id: trip.id, _user_id: memberId });
      if (error) throw error;
    },
    onSuccess: async () => {
      toast.success("המשתתף הוסר");
      await qc.invalidateQueries({ queryKey: ["trip", trip.id] });
      await qc.invalidateQueries({ queryKey: ["trips-list"] });
    },
    onError: (e: { code?: string; message?: string }) => toast.error(membershipErrorMessage(e, "ההסרה נכשלה")),
  });

  function handleRemove(id: string, label: string) {
    if (remove.isPending || !assertOnline()) return;
    if (!window.confirm(`להסיר את ${label} מהטיול?`)) return;
    remove.mutate(id);
  }

  if (list.members.length === 0 && !list.owner) return null;
  return (
    <div className="space-y-2">
      <div className="text-sm text-[color:var(--ob-muted)]">משתתפים</div>
      <ul className="space-y-1.5">
        {list.owner && (
          <li className="flex items-center justify-between gap-3 min-h-11 text-sm">
            <span><bdi>{list.owner.label}</bdi>{list.owner.isMe ? " (אתה)" : ""}</span>
          </li>
        )}
        {list.members.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-3 min-h-11 text-sm">
            <span><bdi>{m.label}</bdi>{m.isMe ? " (אתה)" : ""}</span>
            {iAmOwner && (
              <button
                type="button"
                onClick={() => handleRemove(m.id, m.label)}
                disabled={remove.isPending}
                aria-label={`הסר את ${m.label}`}
                className="flex items-center gap-1.5 h-11 px-3 rounded-full border border-[color:var(--destructive)] text-sm text-[color:var(--destructive)] disabled:opacity-50"
              >
                <UserMinus size={14} /> הסר
              </button>
            )}
          </li>
        ))}
      </ul>
      {list.members.length === 0 && <p className="text-xs text-[color:var(--ob-muted)]">עוד אין משתתפים. אפשר לשתף את הטיול בקישור.</p>}
    </div>
  );
}

/** "עזוב טיול" for a participant who is not the owner (leave_trip), then moves this device off the trip. */
export function LeaveTripRow({ trip, allTrips }: { trip: { id: string; title: string }; allTrips: ReadonlyArray<{ id: string }> }) {
  const qc = useQueryClient();
  const navigate = useNavigate();

  const leave = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("leave_trip", { _trip_id: trip.id });
      if (error) throw error;
    },
    onSuccess: () => {
      const next = afterLeave(allTrips, trip.id, getActiveTripId());
      if (next.changeActive) {
        if (next.nextActiveId) setActiveTripId(next.nextActiveId);
        else clearActiveTripId();
      }
      qc.clear();
      toast.success("עזבת את הטיול");
      void navigate({ to: next.destination });
    },
    onError: (e: { code?: string; message?: string }) => toast.error(membershipErrorMessage(e, "העזיבה נכשלה")),
  });

  function handleLeave() {
    if (leave.isPending || !assertOnline()) return;
    if (!window.confirm(`לעזוב את הטיול "${trip.title}"? תוכלו להצטרף שוב רק עם קישור שיתוף.`)) return;
    leave.mutate();
  }

  return (
    <div className="pt-2 border-t border-[color:var(--ob-line)] flex items-center justify-between gap-3">
      <div className="text-sm text-[color:var(--ob-muted)]">עזיבת הטיול</div>
      <button
        type="button"
        onClick={handleLeave}
        disabled={leave.isPending}
        className="flex items-center gap-2 h-11 px-3 rounded-full border border-[color:var(--destructive)] text-sm text-[color:var(--destructive)] disabled:opacity-50"
      >
        <LogOut size={14} /> {leave.isPending ? "עוזב..." : "עזוב טיול"}
      </button>
    </div>
  );
}
