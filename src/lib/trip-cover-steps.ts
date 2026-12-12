/**
 * The writes behind "העלה תמונה" and "הסר תמונה" for the trip cover, with an exact undo (#45).
 * Storage and table calls are injected so the order is unit-tested without Supabase.
 *
 * Set (upload): upload the new file → point trips.cover_photo_path at it. If that update fails,
 *   the new file is deleted again and nothing changed. The previous file is deleted only after the
 *   update succeeded, and only once the undo window has passed (so "בטל" can still show it).
 * Remove: clear trips.cover_photo_path; the file is deleted once the undo window has passed.
 * Undo (within the window): put the previous path back; after an upload, delete the new file.
 * A file is deleted late only if the trip does not point at it again (re-read first).
 * If the page closes inside the window, the old file stays in storage (unreferenced).
 */
export type CoverApi = {
  upload: (path: string, blob: Blob) => Promise<void>;
  remove: (path: string) => Promise<void>;
  /** Writes cover_photo_path (only if it differs) and returns its undo. */
  setPath: (next: string | null) => Promise<{ undo: () => Promise<void> }>;
  /** The trip's cover_photo_path as stored now. */
  readPath: () => Promise<string | null>;
  /** Runs fn after ms (setTimeout in the app). */
  later: (fn: () => void, ms: number) => void;
};

export type CoverChange = { undo: () => Promise<void> };

/** Delete `path` later, unless the change was undone or the trip points at it again. */
function deleteLater(api: CoverApi, path: string | null, afterMs: number, state: { undone: boolean; done: boolean }) {
  api.later(() => {
    state.done = true;
    if (state.undone || !path) return;
    void api
      .readPath()
      .then((now) => (now === path ? undefined : api.remove(path)))
      .catch(() => {
        /* left in storage; harmless (unreferenced) */
      });
  }, afterMs);
}

export async function setCover(api: CoverApi, args: { prevPath: string | null; newPath: string; blob: Blob; undoMs: number }): Promise<CoverChange> {
  await api.upload(args.newPath, args.blob);
  let res: { undo: () => Promise<void> };
  try {
    res = await api.setPath(args.newPath);
  } catch (e) {
    await api.remove(args.newPath).catch(() => {});
    throw e;
  }
  const state = { undone: false, done: false };
  deleteLater(api, args.prevPath, args.undoMs, state);
  return {
    undo: async () => {
      if (state.done) throw new Error("זמן הביטול עבר");
      state.undone = true;
      await res.undo();
      await api.remove(args.newPath).catch(() => {});
    },
  };
}

export async function removeCover(api: CoverApi, args: { prevPath: string; undoMs: number }): Promise<CoverChange> {
  const res = await api.setPath(null);
  const state = { undone: false, done: false };
  deleteLater(api, args.prevPath, args.undoMs, state);
  return {
    undo: async () => {
      if (state.done) throw new Error("זמן הביטול עבר");
      state.undone = true;
      await res.undo();
    },
  };
}
