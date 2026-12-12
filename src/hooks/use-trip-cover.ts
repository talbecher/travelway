import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { assertOnline } from "@/hooks/use-online";
import { showUndoToast, UNDO_MS } from "@/components/DataGuard";
import { updateWithUndo } from "@/lib/undo-write";
import { resizeToJpeg } from "@/lib/image-resize";
import { COVER_BUCKET, COVER_URL_TTL, coverPathFor, coverRefreshDelayMs, isCoverPath } from "@/lib/trip-cover";
import { removeCover, setCover, type CoverApi } from "@/lib/trip-cover-steps";

/**
 * Signed URL of the trip's uploaded cover, signed by the client (storage policy 0019) and kept in
 * component state only (never persisted: the React Query cache goes to IndexedDB). Signed again a
 * minute before it expires, and once more if the image fails to load; after that `failed`.
 */
export function useCoverUrl(tripId: string | null | undefined, path: string | null | undefined) {
  const [state, setState] = useState<{ path: string | null; url: string | null; failed: boolean }>({ path: null, url: null, failed: false });
  const [nonce, setNonce] = useState(0);
  const retriedFor = useRef<string | null>(null);
  const valid = !!path && isCoverPath(path, tripId);

  useEffect(() => {
    if (!path || !valid) {
      setState({ path: null, url: null, failed: !!path });
      return;
    }
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sign = async () => {
      const { data, error } = await supabase.storage.from(COVER_BUCKET).createSignedUrl(path, COVER_URL_TTL);
      if (!alive) return;
      if (error || !data?.signedUrl) {
        setState({ path, url: null, failed: true });
        return;
      }
      setState({ path, url: data.signedUrl, failed: false });
      timer = setTimeout(() => void sign(), coverRefreshDelayMs(COVER_URL_TTL));
    };
    void sign();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [path, valid, nonce]);

  /** <img onError>: sign once more (an expired URL), then give up. */
  const onError = useCallback(() => {
    if (!path) return;
    if (retriedFor.current !== path) {
      retriedFor.current = path;
      setNonce((n) => n + 1);
    } else setState({ path, url: null, failed: true });
  }, [path]);

  const current = state.path === path;
  return { url: current ? state.url : null, failed: !!path && (!valid || (current && state.failed)), onError };
}

/** "העלה תמונה" / "הסר תמונה" for the trip cover, each with "בטל" (#45). */
export function useCoverActions(tripId: string | null | undefined, currentPath: string | null | undefined) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<"upload" | "remove" | null>(null);

  const refresh = useCallback(() => {
    void qc.invalidateQueries({ queryKey: ["trip", tripId] });
  }, [qc, tripId]);

  const api = useCallback((): CoverApi => {
    const prev = currentPath ?? null;
    return {
      upload: async (path, blob) => {
        const { error } = await supabase.storage.from(COVER_BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false });
        if (error) throw error;
      },
      remove: async (path) => {
        const { error } = await supabase.storage.from(COVER_BUCKET).remove([path]);
        if (error) throw error;
      },
      setPath: async (next) => updateWithUndo("trips", tripId!, { cover_photo_path: prev }, { cover_photo_path: next }),
      readPath: async () => {
        const { data, error } = await supabase.from("trips").select("cover_photo_path").eq("id", tripId!).maybeSingle();
        if (error) throw error;
        return (data as { cover_photo_path?: string | null } | null)?.cover_photo_path ?? null;
      },
      // A little after the toast's "בטל" is gone.
      later: (fn, ms) => void setTimeout(fn, ms),
    };
  }, [tripId, currentPath]);

  const upload = useCallback(
    async (file: File): Promise<boolean> => {
      if (!tripId || busy || !assertOnline()) return false;
      setBusy("upload");
      try {
        const { blob } = await resizeToJpeg(file);
        const change = await setCover(api(), {
          prevPath: currentPath ?? null,
          newPath: coverPathFor(tripId, crypto.randomUUID()),
          blob,
          undoMs: UNDO_MS + 2000,
        });
        refresh();
        showUndoToast("תמונת הכיסוי עודכנה לכל המשתתפים", change.undo, { onUndone: refresh, undoneMessage: "בוטל · התמונה הקודמת הוחזרה" });
        return true;
      } catch (e) {
        toast.error(e instanceof Error ? `העלאת התמונה נכשלה: ${e.message}` : "העלאת התמונה נכשלה");
        return false;
      } finally {
        setBusy(null);
      }
    },
    [tripId, busy, api, currentPath, refresh],
  );

  const remove = useCallback(async (): Promise<boolean> => {
    if (!tripId || !currentPath || busy || !assertOnline()) return false;
    setBusy("remove");
    try {
      const change = await removeCover(api(), { prevPath: currentPath, undoMs: UNDO_MS + 2000 });
      refresh();
      showUndoToast("תמונת הכיסוי הוסרה", change.undo, { onUndone: refresh, undoneMessage: "בוטל · התמונה הוחזרה" });
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? `ההסרה נכשלה: ${e.message}` : "ההסרה נכשלה");
      return false;
    } finally {
      setBusy(null);
    }
  }, [tripId, currentPath, busy, api, refresh]);

  return { busy, upload, remove };
}
