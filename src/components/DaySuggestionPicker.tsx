import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { ChevronLeft, MapPin, CalendarCheck, Clock, X } from "lucide-react";
import { useDayEntriesGeo } from "@/hooks/use-trip";
import { recLatLng, fmtApproxDistance } from "@/lib/day-suggest";
import { planDayPicker } from "@/lib/day-picker";
import { hebDate, todayLocal } from "@/lib/format";

/** The recommendation fields the picker reads (proximity hint + "already in this day"). */
export type PickerRec = {
  id: string;
  latitude?: number | string | null;
  longitude?: number | string | null;
  google_maps_url?: string | null;
};

export type PickerDay = { id: string; day_number: number; date: string; city_label: string | null };

/**
 * Day list for "add to day" + optional proximity hint. Both the hint and the day rows call the same onPick.
 * While the trip is active, past days sit behind a collapsed "earlier days" and are never suggested.
 * Days already holding the rec are announced at the top (with a link), marked, never suggested, and a
 * tap on one asks for confirmation before adding again.
 */
export function DaySuggestionPicker({ rec, days, disabled, onPick, onOpenDay }: {
  rec: PickerRec; days: PickerDay[]; disabled: boolean;
  /** `time` is "HH:MM" when the optional "בחר שעה" was used, otherwise null (placed near the closest stop). */
  onPick: (dayId: string, time: string | null) => void;
  /** Called when a "already in day" link is followed, so the host can close its sheets. */
  onOpenDay?: () => void;
}) {
  const geo = useDayEntriesGeo();
  const today = todayLocal();
  const plan = useMemo(
    // Only use complete, successfully loaded data for suggestion/"already"; the day split always applies.
    () => planDayPicker(recLatLng(rec), rec.id, days, geo.status === "success" && geo.data ? geo.data : null, today),
    [geo.status, geo.data, rec, days, today],
  );
  const { suggestion, alreadyInDayIds, alreadyInDays, mainDays, pastDays } = plan;
  const [pastOpen, setPastOpen] = useState(false);
  const [confirmDayId, setConfirmDayId] = useState<string | null>(null);
  const [timeOpen, setTimeOpen] = useState(false);
  const [time, setTime] = useState("");
  useEffect(() => { setConfirmDayId(null); setPastOpen(false); setTimeOpen(false); setTime(""); }, [rec.id]);

  const pick = (dayId: string) => {
    if (alreadyInDayIds.has(dayId) && confirmDayId !== dayId) { setConfirmDayId(dayId); return; }
    setConfirmDayId(null);
    onPick(dayId, (timeOpen && time.trim()) || null);
  };

  const row = (d: PickerDay) => {
    const hl = suggestion?.dayId === d.id;
    const already = alreadyInDayIds.has(d.id);
    const confirming = confirmDayId === d.id;
    return (
      <div key={d.id} className={`rounded-lg border bg-background ${hl ? "border-[color:var(--accent)] border-2" : already ? "border-[color:var(--warning)]" : "border-border"}`}>
        <button type="button" disabled={disabled} onClick={() => pick(d.id)} aria-expanded={already ? confirming : undefined}
          className="w-full text-right flex justify-between items-center px-3 py-2 min-h-0 disabled:opacity-60">
          <span className="text-sm flex items-center gap-1.5">
            יום {d.day_number} · {hebDate(d.date)}
            {hl && <span className="text-[10px] px-1.5 rounded-full bg-[color:var(--accent)] text-primary-foreground">קרוב</span>}
            {already && <span className="text-[10px] px-1.5 rounded-full bg-[color:color-mix(in_oklab,var(--warning)_25%,transparent)] text-foreground">כבר ביום זה</span>}
          </span>
          <span className="text-xs text-muted-foreground" dir="ltr">{d.city_label}</span>
        </button>
        {confirming && (
          <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2" role="alert">
            <span className="text-xs text-foreground flex-1 min-w-[10rem]">ההמלצה כבר ביום {d.day_number}. להוסיף אותה שוב?</span>
            <button type="button" disabled={disabled} onClick={() => pick(d.id)}
              className="min-h-11 rounded-lg bg-[color:var(--accent)] px-3 text-xs font-medium text-white disabled:opacity-60">
              הוסף שוב
            </button>
            <button type="button" onClick={() => setConfirmDayId(null)}
              className="min-h-11 rounded-lg border border-border px-3 text-xs font-medium text-foreground">
              ביטול
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-1 pt-2 max-h-[60vh] overflow-y-auto">
      <div className="mb-2 rounded-lg border border-border bg-background px-3 py-1.5" data-day-picker-time>
        {timeOpen ? (
          <div className="flex items-center gap-2">
            <Clock size={14} className="shrink-0 text-muted-foreground" aria-hidden />
            <label className="text-xs text-muted-foreground shrink-0" htmlFor={`day-picker-time-${rec.id}`}>שעה</label>
            <input id={`day-picker-time-${rec.id}`} type="time" value={time} onChange={(e) => setTime(e.target.value)} dir="ltr"
              className="min-h-11 flex-1 min-w-0 rounded-md border border-border bg-background px-2 text-sm tabular-nums" />
            <button type="button" onClick={() => { setTimeOpen(false); setTime(""); }} aria-label="בלי שעה"
              className="w-11 h-11 shrink-0 rounded-md flex items-center justify-center text-muted-foreground">
              <X size={16} />
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setTimeOpen(true)}
            className="flex min-h-11 w-full items-center gap-2 text-right text-xs text-muted-foreground">
            <Clock size={14} className="shrink-0" aria-hidden />
            <span className="flex-1">בלי שעה: אחרי התחנה הקרובה ביום (עד 3 ק״מ), אחרת בסוף</span>
            <span className="shrink-0 font-medium text-[color:var(--accent)]">בחר שעה</span>
          </button>
        )}
      </div>
      {alreadyInDays.length > 0 && (
        <div role="status"
          className="mb-2 flex items-start gap-2 rounded-lg border-2 border-[color:var(--warning)] bg-[color:color-mix(in_oklab,var(--warning)_14%,transparent)] px-3 py-2">
          <CalendarCheck size={16} className="mt-0.5 shrink-0 text-[color:var(--warning)]" />
          <p className="text-sm font-medium text-foreground leading-6">
            כבר{" "}
            {alreadyInDays.map((d, i) => (
              <span key={d.id}>
                {i > 0 && ", "}
                <Link to="/itinerary/$dayId" params={{ dayId: d.id }} onClick={onOpenDay}
                  className="underline underline-offset-2 decoration-[color:var(--warning)] whitespace-nowrap">
                  ביום {d.day_number} · {hebDate(d.date)}
                </Link>
              </span>
            ))}
          </p>
        </div>
      )}
      {suggestion && (
        <button type="button" disabled={disabled} onClick={() => pick(suggestion.dayId)}
          className="w-full text-right flex items-center gap-2 rounded-lg border border-[color:var(--accent)] bg-[color:color-mix(in_oklab,var(--accent)_10%,transparent)] px-3 py-2 mb-2 min-h-11 disabled:opacity-60">
          <MapPin size={16} className="shrink-0 text-[color:var(--accent)]" />
          <span className="text-sm">קרוב לתחנה ביום {suggestion.dayNumber} · {fmtApproxDistance(suggestion.km)}{suggestion.stopTitle ? ` מ${suggestion.stopTitle}` : ""}</span>
        </button>
      )}
      {days.length === 0 && <div className="text-sm text-muted-foreground py-4 text-center">אין ימים במסלול</div>}
      {mainDays.map(row)}
      {pastDays.length > 0 && (
        <div className="pt-2">
          <button type="button" onClick={() => setPastOpen((v) => !v)} aria-expanded={pastOpen}
            className="flex min-h-11 w-full items-center gap-1 px-1 text-xs font-medium text-muted-foreground">
            ימים קודמים ({pastDays.length})
            <ChevronLeft size={14} className={`transition-transform ${pastOpen ? "-rotate-90" : ""}`} />
          </button>
          {pastOpen && <div className="space-y-1">{pastDays.map(row)}</div>}
        </div>
      )}
    </div>
  );
}
