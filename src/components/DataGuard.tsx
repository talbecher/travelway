import { useCallback, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { toast } from "sonner";
import { Undo2 } from "lucide-react";
import { ChoiceDialog } from "@/components/StopRecLink";
import { assertOnline } from "@/hooks/use-online";
import { emptiedQuestion } from "@/lib/edit-guard";

/**
 * Data-loss protection UI shared by every edit and delete path:
 *  - showUndoToast: "נשמר · בטל" (6 seconds). The same undo is also offered as a row inside any
 *    open sheet (SheetUndoBar, rendered by BottomSheet), since a modal sheet blocks the toast (#42);
 *  - useConfirm / useEmptiedGuard: promise-based questions on top of ChoiceDialog.
 */

export const UNDO_MS = 6000;

type PendingUndo = { id: number; message: string; run: () => void };
let pending: PendingUndo | null = null;
const listeners = new Set<() => void>();
let seq = 0;

function setPending(next: PendingUndo | null) {
  pending = next;
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/**
 * Success toast with "בטל" for UNDO_MS. `undo` puts back exactly what the write changed; it runs
 * at most once (toast or sheet row). `onUndone` refreshes queries / local state after it.
 */
export function showUndoToast(
  message: string,
  undo: () => Promise<void>,
  opts: { onUndone?: () => void; undoneMessage?: string } = {},
) {
  const id = ++seq;
  let used = false;
  let toastId: string | number | undefined;
  const run = async () => {
    if (used) return;
    if (!assertOnline()) return;
    used = true;
    if (pending?.id === id) setPending(null);
    if (toastId != null) toast.dismiss(toastId);
    try {
      await undo();
    } catch (e) {
      toast.error(e instanceof Error ? `הביטול נכשל: ${e.message}` : "הביטול נכשל");
      return;
    }
    opts.onUndone?.();
    toast.success(opts.undoneMessage ?? "בוטל · הערכים הקודמים הוחזרו");
  };
  toastId = toast.success(message, {
    duration: UNDO_MS,
    action: { label: "בטל", onClick: () => void run() },
  });
  setPending({ id, message, run: () => void run() });
  setTimeout(() => {
    if (pending?.id === id) setPending(null);
  }, UNDO_MS);
}

/** The pending undo as a row inside an open sheet (the toast under a modal sheet can't be tapped). */
export function SheetUndoBar() {
  const current = useSyncExternalStore(subscribe, () => pending, () => null);
  if (!current) return null;
  return (
    <div
      dir="rtl"
      role="status"
      data-sheet-undo
      className="mb-2 flex items-center gap-2 rounded-xl border border-border bg-[color:var(--surface-2)] px-3 text-[13px] text-foreground"
    >
      <span className="min-w-0 flex-1 truncate">{current.message}</span>
      <button
        type="button"
        onClick={current.run}
        data-sheet-undo-button
        className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-2 font-medium text-[color:var(--accent)]"
      >
        <Undo2 size={14} aria-hidden="true" /> בטל
      </button>
    </div>
  );
}

type ConfirmOpts = {
  title: string;
  description?: ReactNode;
  /** The action's label ("מחק", "שמור", "צא"). */
  confirmLabel: string;
  /** The way back; when given it is the default (focused) choice and there is no extra "ביטול". */
  backLabel?: string;
  danger?: boolean;
  testId?: string;
};

/** `await confirm({...})` → true only when the action was chosen. Render `dialog`. */
export function useConfirm() {
  const [opts, setOpts] = useState<ConfirmOpts | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);
  const settle = useCallback((v: boolean) => {
    resolver.current?.(v);
    resolver.current = null;
    setOpts(null);
  }, []);
  const confirm = useCallback((o: ConfirmOpts) => {
    resolver.current?.(false);
    setOpts(o);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);
  const choices = opts
    ? opts.backLabel
      ? [
          { label: opts.backLabel, primary: true, testId: `${opts.testId ?? "confirm"}-back`, onSelect: () => settle(false) },
          { label: opts.confirmLabel, danger: opts.danger, testId: `${opts.testId ?? "confirm"}-ok`, onSelect: () => settle(true) },
        ]
      : [{ label: opts.confirmLabel, danger: opts.danger, testId: `${opts.testId ?? "confirm"}-ok`, onSelect: () => settle(true) }]
    : [];
  const dialog = (
    <ChoiceDialog
      open={!!opts}
      title={opts?.title ?? ""}
      description={opts?.description}
      choices={choices}
      hideCancel={!!opts?.backLabel}
      onCancel={() => settle(false)}
    />
  );
  return { confirm, dialog };
}

/**
 * Before a save that empties non-empty fields (emptiedFields): "מחקת את {שם}. לשמור בכל זאת?",
 * "חזור לעריכה" (default) or "שמור". `check([])` resolves true without asking.
 */
export function useEmptiedGuard() {
  const { confirm, dialog } = useConfirm();
  const check = useCallback(
    (keys: readonly string[]) =>
      keys.length === 0
        ? Promise.resolve(true)
        : confirm({
            title: emptiedQuestion(keys),
            confirmLabel: "שמור",
            backLabel: "חזור לעריכה",
            testId: "emptied",
          }),
    [confirm],
  );
  return { check, dialog };
}

/** Delete question: "מחק" in red, "ביטול" focused. */
export function deleteConfirmOpts(title: string, description?: ReactNode): ConfirmOpts {
  return { title, description, confirmLabel: "מחק", danger: true, testId: "delete" };
}

/** Leaving an editor with unsaved changes. */
export const DISCARD_CONFIRM: ConfirmOpts = {
  title: "לצאת בלי לשמור?",
  description: "השינויים שלא נשמרו יאבדו.",
  confirmLabel: "צא",
  backLabel: "המשך לערוך",
  testId: "discard",
};
