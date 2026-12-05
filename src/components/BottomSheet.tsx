import { Drawer } from "vaul";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useBlocker } from "@tanstack/react-router";
import { cn } from "@/lib/utils";
import { DISCARD_CONFIRM, SheetUndoBar, useConfirm } from "@/components/DataGuard";
import { isDirty } from "@/lib/edit-guard";

/**
 * Unsaved-changes guard: a form inside a sheet calls useSheetDirty(isDirty). While any form in
 * the sheet is dirty, dragging it down, tapping the backdrop, Escape and router "back" ask
 * "לצאת בלי לשמור?" ("המשך לערוך" is the default) instead of closing.
 */
type SheetGuardValue = {
  setDirty: (id: string, dirty: boolean) => void;
  /** Closes the sheet; while a form in it is dirty, asks "לצאת בלי לשמור?" first. */
  requestClose: () => void;
};
const SheetGuardContext = createContext<SheetGuardValue | null>(null);

export function useSheetDirty(dirty: boolean) {
  const guard = useContext(SheetGuardContext);
  const id = useId();
  useEffect(() => {
    guard?.setDirty(id, dirty);
  }, [guard, id, dirty]);
  useEffect(() => () => guard?.setDirty(id, false), [guard, id]);
}

/**
 * A form's editable values: true once any differs from the first render's values (stored null
 * and "" are the same), registered with the enclosing sheet's guard.
 */
export function useFormDirty(values: Record<string, unknown>, enabled = true): boolean {
  const initial = useRef(values);
  const dirty = enabled && isDirty(initial.current, values);
  useSheetDirty(dirty);
  return dirty;
}

/** A close action (e.g. an X button inside the sheet) that goes through the unsaved-changes guard. */
export function useSheetClose(): () => void {
  const guard = useContext(SheetGuardContext);
  return guard?.requestClose ?? noop;
}
const noop = () => {};

/** For a component that renders its own <BottomSheet>: place inside it to register `dirty`. */
export function SheetDirty({ dirty }: { dirty: boolean }) {
  useSheetDirty(dirty);
  return null;
}

/** Router navigation (back button included) while a sheet holds unsaved changes. */
function SheetNavGuard({ ask }: { ask: () => Promise<boolean> }) {
  useBlocker({
    shouldBlockFn: async () => !(await ask()),
    enableBeforeUnload: true,
  });
  return null;
}

type BottomSheetFooterContextValue = {
  target: HTMLDivElement | null;
  register: () => () => void;
};

const BottomSheetFooterContext = createContext<BottomSheetFooterContextValue | null>(null);

export function BottomSheetFooter({ children }: { children: ReactNode }) {
  const context = useContext(BottomSheetFooterContext);

  useEffect(() => context?.register(), [context]);

  if (!context?.target) return null;
  return createPortal(children, context.target);
}

export function BottomSheet({
  open,
  onOpenChange,
  title,
  description,
  footer,
  contentClassName,
  bodyClassName,
  repositionInputs = true,
  handleOnly = false,
  children,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  title?: string;
  description?: string;
  footer?: ReactNode;
  contentClassName?: string;
  bodyClassName?: string;
  repositionInputs?: boolean;
  /**
   * Drag-to-dismiss only from the top handle (44px target); dragging or scrolling the content
   * only scrolls it. Off by default, so other sheets keep their behavior.
   */
  handleOnly?: boolean;
  children: ReactNode;
}) {
  const [footerTarget, setFooterTarget] = useState<HTMLDivElement | null>(null);
  const [portalFooterCount, setPortalFooterCount] = useState(0);
  // Each open/close cycle gets a fresh Vaul instance, so keyboard-height refs
  // (initial height, previous viewport diff) never leak into the next opening.
  const [cycle, setCycle] = useState(0);
  const footerContext = useMemo<BottomSheetFooterContextValue>(() => ({
    target: footerTarget,
    register: () => {
      setPortalFooterCount((count) => count + 1);
      return () => setPortalFooterCount((count) => Math.max(0, count - 1));
    },
  }), [footerTarget]);
  const hasFooter = footer != null || portalFooterCount > 0;

  const [dirtyIds, setDirtyIds] = useState<ReadonlySet<string>>(() => new Set());
  const guarded = open && dirtyIds.size > 0;
  const { confirm, dialog: discardDialog } = useConfirm();
  const asking = useRef(false);
  const askDiscard = useCallback(async () => {
    if (asking.current) return false;
    asking.current = true;
    try {
      return await confirm(DISCARD_CONFIRM);
    } finally {
      asking.current = false;
    }
  }, [confirm]);
  const requestClose = useCallback(async () => {
    if (await askDiscard()) onOpenChange(false);
  }, [askDiscard, onOpenChange]);
  const guardedRef = useRef(guarded);
  guardedRef.current = guarded;
  const closeRef = useRef<() => void>(() => {});
  closeRef.current = () => {
    if (guardedRef.current) void requestClose();
    else onOpenChange(false);
  };
  const guardValue = useMemo<SheetGuardValue>(() => ({
    setDirty: (id, dirty) =>
      setDirtyIds((prev) => {
        if (prev.has(id) === dirty) return prev;
        const next = new Set(prev);
        if (dirty) next.add(id);
        else next.delete(id);
        return next;
      }),
    requestClose: () => closeRef.current(),
  }), []);
  // While guarded the drawer is not dismissible (Vaul would close it on drag); a downward drag
  // from the top of the sheet asks instead.
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const askOnDownwardDrag = (startY: number) => {
    // The release can land outside the sheet (a long drag), so it is read on the window.
    window.addEventListener("pointerup", (up) => {
      if (up.clientY - startY > 80) void requestClose();
    }, { once: true });
  };

  return (
    <Drawer.Root
      key={cycle}
      open={open}
      onOpenChange={onOpenChange}
      dismissible={!guarded}
      handleOnly={handleOnly}
      direction="bottom"
      repositionInputs={repositionInputs}
      onAnimationEnd={(isOpen) => {
        if (!isOpen) setCycle((c) => c + 1);
      }}
    >
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-[1000] bg-black/40" />
        <Drawer.Content
          className={cn(
            "fixed inset-x-0 bottom-0 z-[1001] flex max-h-[92dvh] w-full max-w-full min-w-0 flex-col rounded-t-2xl border-t border-border bg-surface outline-none",
            contentClassName,
          )}
          data-sheet-guarded={guarded ? "" : undefined}
          onPointerDownOutside={(e) => {
            if (!guarded) return;
            e.preventDefault();
            void requestClose();
          }}
          onEscapeKeyDown={(e) => {
            if (!guarded) return;
            e.preventDefault();
            void requestClose();
          }}
          onPointerDown={(e) => {
            // With handleOnly Vaul does not call this; the handle below asks instead.
            if (!guarded || handleOnly) return;
            const field = (e.target as HTMLElement).closest("input, textarea, select, button, a, [contenteditable]");
            if (field || (bodyRef.current?.scrollTop ?? 0) > 0) return;
            askOnDownwardDrag(e.clientY);
          }}
        >
          {guarded && <SheetNavGuard ask={askDiscard} />}
          {discardDialog}
          <SheetGuardContext.Provider value={guardValue}>
          <BottomSheetFooterContext.Provider value={footerContext}>
            <header className="shrink-0">
              {handleOnly ? (
                <div
                  className="flex justify-center"
                  data-sheet-handle
                  onPointerDown={(e) => {
                    if (guarded) askOnDownwardDrag(e.clientY);
                  }}
                >
                  {/* preventCycle: a tap on Vaul's handle would otherwise close a guarded sheet unasked. */}
                  <Drawer.Handle
                    preventCycle
                    className="!h-11 !w-32 !bg-transparent !opacity-100 !touch-none"
                  >
                    <span className="absolute inset-x-0 top-1/2 mx-auto h-1 w-10 -translate-y-1/2 rounded-full bg-border-strong" />
                  </Drawer.Handle>
                </div>
              ) : (
                <div className="flex justify-center pb-1.5 pt-2.5">
                  <div className="h-1 w-10 rounded-full bg-border-strong" />
                </div>
              )}
              {title && (
                <Drawer.Title className="px-4 pb-2 text-right text-base font-medium">{title}</Drawer.Title>
              )}
              <Drawer.Description className="sr-only">
                {description ?? title ?? "חלון פעולות"}
              </Drawer.Description>
            </header>
            <div
              ref={bodyRef}
              className={cn(
                "min-h-0 min-w-0 flex-1 max-w-full overflow-y-auto overscroll-contain px-4",
                hasFooter ? "pb-4" : "pb-[calc(1rem+env(safe-area-inset-bottom))]",
                bodyClassName,
              )}
            >
              {open && <SheetUndoBar />}
              {children}
            </div>
            <div
              ref={setFooterTarget}
              className={cn(
                "min-w-0 shrink-0 border-t border-border bg-surface px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]",
                !hasFooter && "hidden",
              )}
            >
              {footer}
            </div>
          </BottomSheetFooterContext.Provider>
          </SheetGuardContext.Provider>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
