import { useState, type ReactNode } from "react";
import * as AlertDialogPrimitive from "@radix-ui/react-alert-dialog";
import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Link2, Unlink } from "lucide-react";
import { toast } from "sonner";
import { assertOnline } from "@/hooks/use-online";
import { setStopLinkedRecommendation } from "@/lib/recommendations";

export type Choice = { label: string; onSelect: () => void; primary?: boolean; testId?: string; danger?: boolean };

/**
 * A small centered question with labelled choices (the first primary choice gets focus, so it is
 * the default). Above BottomSheet's layer, so it can be asked from inside an open sheet.
 */
export function ChoiceDialog({
  open,
  title,
  description,
  choices,
  onCancel,
  hideCancel = false,
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  choices: Choice[];
  onCancel: () => void;
  /** No separate "ביטול" row: one of the choices already means "back" (Escape still cancels). */
  hideCancel?: boolean;
}) {
  return (
    <AlertDialogPrimitive.Root open={open} onOpenChange={(o) => !o && onCancel()}>
      <AlertDialogPrimitive.Portal>
        <AlertDialogPrimitive.Overlay className="fixed inset-0 z-[1100] bg-black/50" />
        <AlertDialogPrimitive.Content
          dir="rtl"
          data-choice-dialog
          onOpenAutoFocus={(e) => {
            // The primary choice is the default (Radix would focus "ביטול").
            const primary = (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>("[data-choice-primary]");
            if (primary) {
              e.preventDefault();
              primary.focus();
            }
          }}
          className="fixed left-1/2 top-1/2 z-[1101] w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 space-y-4 rounded-2xl border border-border bg-surface p-5 text-foreground shadow-lg outline-none"
        >
          <AlertDialogPrimitive.Title className="text-[16px] font-semibold leading-snug">
            {title}
          </AlertDialogPrimitive.Title>
          {description ? (
            <AlertDialogPrimitive.Description className="text-[13px] text-muted-foreground">
              {description}
            </AlertDialogPrimitive.Description>
          ) : (
            <AlertDialogPrimitive.Description className="sr-only">{title}</AlertDialogPrimitive.Description>
          )}
          <div className="flex flex-col gap-2">
            {choices.map((c) => (
              <AlertDialogPrimitive.Action asChild key={c.label}>
                <button
                  type="button"
                  data-choice-primary={c.primary ? "" : undefined}
                  data-testid={c.testId}
                  onClick={c.onSelect}
                  className={
                    "min-h-11 w-full rounded-xl px-3 text-[15px] font-medium " +
                    (c.primary
                      ? "bg-[color:var(--accent)] text-white"
                      : c.danger
                        ? "border border-[color:var(--accent-2)]/40 bg-card text-[color:var(--accent-2)]"
                        : "border border-border bg-card text-foreground")
                  }
                >
                  {c.label}
                </button>
              </AlertDialogPrimitive.Action>
            ))}
            {!hideCancel && (
              <AlertDialogPrimitive.Cancel asChild>
                <button type="button" className="min-h-11 w-full rounded-xl text-[14px] text-muted-foreground">
                  ביטול
                </button>
              </AlertDialogPrimitive.Cancel>
            )}
          </div>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  );
}

type AskOpts = { title: string; description?: ReactNode; choices: Choice[] };

/** `ask(...)` opens a ChoiceDialog; render `dialog` somewhere that stays mounted. */
export function useChoiceDialog() {
  const [opts, setOpts] = useState<AskOpts | null>(null);
  const close = () => setOpts(null);
  const dialog = (
    <ChoiceDialog
      open={!!opts}
      title={opts?.title ?? ""}
      description={opts?.description}
      choices={(opts?.choices ?? []).map((c) => ({
        ...c,
        onSelect: () => {
          close();
          c.onSelect();
        },
      }))}
      onCancel={close}
    />
  );
  return { ask: (o: AskOpts) => setOpts(o), dialog };
}

/**
 * "נתק המלצה": `unlink` clears the stop's linked_recommendation_id (the recommendation itself,
 * its status and rating are untouched), with a toast and "בטל"; `relink` puts the same link back
 * (the toast's "בטל", and the sheet's own "בטל" while it is open, since a modal sheet blocks the
 * toast). `onChange` lets an open sheet update its own copy of the stop right away.
 */
export function useUnlinkStopRec() {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["day-entries"] });
    qc.invalidateQueries({ queryKey: ["day-entries-summary"] });
    qc.invalidateQueries({ queryKey: ["linked-recs"] });
  };
  const relink = async (entryId: string, recId: string, onChange?: (linkedId: string | null) => void) => {
    if (!assertOnline()) return false;
    try {
      await setStopLinkedRecommendation(entryId, recId);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "שגיאה בביטול");
      return false;
    }
    onChange?.(recId);
    refresh();
    return true;
  };
  const unlink = async (entryId: string, recId: string, onChange?: (linkedId: string | null) => void) => {
    if (!assertOnline()) return false;
    try {
      await setStopLinkedRecommendation(entryId, null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "שגיאה בניתוק");
      return false;
    }
    onChange?.(null);
    refresh();
    toast.success("הקישור להמלצה נותק", {
      action: { label: "בטל", onClick: () => void relink(entryId, recId, onChange) },
    });
    return true;
  };
  return { unlink, relink };
}

/** In the open sheet right after "נתק המלצה": what was unlinked, and "בטל". */
export function StopRecUnlinkedRow({ recName, onUndo }: { recName: string; onUndo: () => void }) {
  return (
    <div className="flex items-center gap-2 flex-wrap text-[12px] text-muted-foreground" data-stop-rec-unlinked>
      <Unlink size={12} aria-hidden="true" />
      <span>
        הקישור ל-<bdi>{recName}</bdi> נותק
      </span>
      <button
        type="button"
        onClick={onUndo}
        data-stop-relink
        className="inline-flex min-h-11 items-center rounded-full px-2 font-medium text-[color:var(--accent)]"
      >
        בטל
      </button>
    </div>
  );
}

/**
 * The stop sheet's link line: "מסונכרן עם המלצות" when the stop still names its linked
 * recommendation, else a warning "מקושר ל-{name}"; with a small "נתק המלצה" next to it.
 */
export function StopRecLinkRow({
  recName,
  conflict,
  onUnlink,
}: {
  recName: string | null;
  conflict: boolean;
  onUnlink: () => void;
}) {
  return (
    <div className="flex items-center gap-2 flex-wrap" data-stop-rec-link={conflict ? "conflict" : "ok"}>
      {conflict && recName ? (
        <span className="inline-flex items-center gap-1 text-[12px] font-medium text-amber-700 dark:text-amber-400" role="note">
          <AlertTriangle size={13} aria-hidden="true" />
          <span>
            מקושר ל-<bdi>{recName}</bdi>
          </span>
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 text-[11px] text-[color:var(--accent-3)]">
          <Link2 size={12} aria-hidden="true" /> מסונכרן עם המלצות
        </span>
      )}
      <button
        type="button"
        onClick={onUnlink}
        data-stop-unlink
        className="inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-[12px] text-muted-foreground underline-offset-2 hover:underline"
      >
        <Unlink size={12} aria-hidden="true" /> נתק המלצה
      </button>
    </div>
  );
}
