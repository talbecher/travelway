import { useEffect, useRef, useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";

export type StopsBarRow = {
  id: string;
  /** The stop's number in the day list and on its pin. */
  number: number;
  title: string;
  time: string | null;
  state?: "now" | "next" | "past";
  /** False: nothing to draw on the map; a tap opens the stop's details instead. */
  located: boolean;
};

const SWIPE_PX = 24;

/**
 * Bottom bar of the full-screen day map: one line about what is next, opening (tap or swipe) into
 * the day's stops. Current / next / past come from the caller, as in the day list.
 */
export function DayMapStopsBar({
  rows,
  nextNote,
  nextDistance,
  barRef,
  onPick,
}: {
  rows: StopsBarRow[];
  /** "בעוד 40 דק׳" beside the next stop. */
  nextNote?: string | null;
  /** "350 מ׳ ממך": only with an up-to-date position. */
  nextDistance?: string | null;
  barRef?: React.RefObject<HTMLDivElement | null>;
  onPick: (row: StopsBarRow) => void;
}) {
  const [open, setOpen] = useState(false);
  const listRef = useRef<HTMLOListElement | null>(null);
  const downY = useRef<number | null>(null);
  const swiped = useRef(false);

  const now = rows.find((r) => r.state === "now") ?? null;
  const next = rows.find((r) => r.state === "next") ?? null;
  const missing = rows.filter((r) => !r.located).length;
  const lead = next ?? now;
  const leadLabel = next ? "הבא" : "האחרונה להיום";

  // Opening shows the current stop (or the next one), not the start of the day.
  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    const row = list?.querySelector<HTMLElement>('[data-bar-state="now"], [data-bar-state="next"]');
    if (list && row) list.scrollTop = Math.max(0, row.offsetTop - list.offsetTop - 4);
  }, [open]);

  return (
    <div
      ref={barRef}
      dir="rtl"
      data-day-map-bar={open ? "open" : "closed"}
      className="absolute inset-x-0 bottom-0 z-[600] rounded-t-2xl border-t border-border bg-card shadow-[0_-4px_20px_rgba(0,0,0,0.18)]"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls="day-map-stops"
        aria-label={open ? "סגירת רשימת התחנות" : "פתיחת רשימת התחנות"}
        onPointerDown={(e) => { downY.current = e.clientY; swiped.current = false; }}
        onPointerUp={(e) => {
          const dy = downY.current == null ? 0 : e.clientY - downY.current;
          downY.current = null;
          if (Math.abs(dy) < SWIPE_PX) return;
          swiped.current = true;
          setOpen(dy < 0);
        }}
        onPointerCancel={() => { downY.current = null; }}
        onClick={() => {
          // The click that ends a swipe must not undo it.
          if (swiped.current) { swiped.current = false; return; }
          setOpen((v) => !v);
        }}
        className="relative flex min-h-[60px] w-full touch-none items-center gap-3 px-4 pb-2 pt-3.5 text-right"
      >
        <span aria-hidden className="absolute left-1/2 top-1.5 h-1 w-9 -translate-x-1/2 rounded-full bg-muted-foreground/35" />
        <span className="min-w-0 flex-1">
          {lead && !open ? (
            <>
              <span className="flex min-w-0 items-baseline gap-1.5 text-[15px] font-semibold">
                <span className="shrink-0 text-[color:var(--accent-text)]">{leadLabel}:</span>
                {lead.time && <span dir="ltr" className="shrink-0 tabular-nums">{lead.time.slice(0, 5)}</span>}
                <bdi className="truncate">{lead.title}</bdi>
              </span>
              {next && (now || nextNote || nextDistance) && (
                <span className="block truncate text-[12px] text-muted-foreground">
                  {[nextNote, nextDistance, now ? `עכשיו: ${now.title}` : null].filter(Boolean).join(" · ")}
                </span>
              )}
            </>
          ) : (
            <span className="block text-[15px] font-semibold">
              {rows.length === 1 ? "תחנה אחת" : `${rows.length} תחנות`}
              {missing > 0 && <span className="text-[12px] font-normal text-muted-foreground"> · {missing} בלי מיקום</span>}
            </span>
          )}
        </span>
        {open ? <ChevronDown size={20} className="shrink-0 text-muted-foreground" aria-hidden /> : <ChevronUp size={20} className="shrink-0 text-muted-foreground" aria-hidden />}
      </button>

      {open && (
        <ol id="day-map-stops" ref={listRef} className="max-h-[calc(45dvh-60px)] overflow-y-auto overscroll-contain border-t border-border px-2 py-1">
          {rows.map((r) => (
            <li key={r.id} data-bar-state={r.state}>
              <button
                type="button"
                onClick={() => { setOpen(false); onPick(r); }}
                className={
                  "flex min-h-12 w-full items-center gap-2.5 rounded-xl px-2 text-right " +
                  (r.state === "now" ? "bg-[color:var(--accent-soft)]" : "")
                }
              >
                <span
                  className={
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 text-[12px] font-bold tabular-nums " +
                    (r.state === "now"
                      ? "border-transparent bg-[color:var(--accent-text)] text-[color:var(--card)]"
                      : r.state === "past"
                        ? "border-border text-muted-foreground"
                        : "border-[color:var(--day-rail)] text-[color:var(--day-rail)]")
                  }
                >
                  {r.number}
                </span>
                <span dir="ltr" className={"w-11 shrink-0 text-[13px] tabular-nums " + (r.state === "past" ? "text-muted-foreground" : "font-semibold")}>
                  {r.time?.slice(0, 5) ?? ""}
                </span>
                <span className={"min-w-0 flex-1 truncate text-[14px] " + (r.state === "past" ? "text-muted-foreground" : "font-medium")}>
                  <bdi>{r.title}</bdi>
                  {r.state === "past" && <span className="sr-only"> (השעה עברה)</span>}
                </span>
                {(r.state === "now" || r.state === "next") && (
                  <span className="shrink-0 text-[12px] font-bold text-[color:var(--accent-text)]">
                    {r.state === "next" ? "הבא" : next ? "עכשיו" : "האחרונה להיום"}
                  </span>
                )}
                {!r.located && <span className="shrink-0 text-[11px] text-muted-foreground">בלי מיקום</span>}
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
