/**
 * The history entry this document was loaded on, and whether that load was a reload.
 * Captured once at router start-up (before any in-app navigation), so routes that load
 * later can still tell "this entry was just reloaded" from "came back to this entry".
 */
type DocumentEntry = { key: string | null; reload: boolean };

let entry: DocumentEntry | null = null;

export function captureDocumentEntry(): void {
  if (entry || typeof window === "undefined") return;
  let reload = false;
  try {
    const nav = performance.getEntriesByType?.("navigation")[0] as PerformanceNavigationTiming | undefined;
    reload = nav?.type === "reload";
  } catch {
    reload = false;
  }
  const state = window.history.state as { __TSR_key?: string; key?: string } | null;
  entry = { key: state?.__TSR_key ?? state?.key ?? null, reload };
}

/** True when `key` is the entry the current document was reloaded on. */
export function isReloadedEntry(key: string | null | undefined): boolean {
  return !!entry?.reload && !!key && entry.key === key;
}
