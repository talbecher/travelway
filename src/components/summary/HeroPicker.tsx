import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Check, ImagePlus, Loader2, Trash2, Upload } from "lucide-react";
import { recommendationBusinessMedia } from "@/lib/place-identity.functions";
import type { VisitRec } from "@/lib/trip-visits";

/**
 * The summary's hero photo, from Google Places only: recommendationBusinessMedia (the
 * authenticated per-recommendation media call, scoped to the trip) returns the place's first
 * Google photo URL and its author attributions. Media lives in component state for this page
 * only: nothing here is stored (AGENTS: Google media is never persisted; the query cache is
 * persisted to IndexedDB, so React Query is not used for it). Only the chosen id is saved.
 */
export type HeroPhoto = { recId: string; url: string; authors: Array<{ name: string; uri: string | null }> };

type Media = { photo: string | null; authors: Array<{ name: string; uri: string | null }> };

/** Requests of this page visit, by trip + recommendation: a remounted sheet asks only once. Memory only. */
export type MediaCache = Map<string, Promise<Media | null>>;

export function useMediaCache(): MediaCache {
  return useState<MediaCache>(() => new Map())[0];
}

function useMediaFetcher(cache: MediaCache) {
  const fetchMedia = useServerFn(recommendationBusinessMedia);
  return (tripId: string, recId: string): Promise<Media | null> => {
    const key = `${tripId}:${recId}`;
    const hit = cache.get(key);
    if (hit) return hit;
    const p = fetchMedia({ data: { tripId, id: recId, photoOnly: true } })
      .then((r) => ({ photo: r.photo ?? null, authors: r.authors ?? [] }))
      .catch(() => {
        cache.delete(key); // a failure may be retried on the next opening
        return null;
      });
    cache.set(key, p);
    return p;
  };
}

/** The chosen photo, fetched on demand while the page is open. Null while loading or when none. */
export function useHeroPhoto(cache: MediaCache, tripId: string | null, recId: string | null, enabled: boolean): HeroPhoto | null {
  const fetchOne = useMediaFetcher(cache);
  const [photo, setPhoto] = useState<HeroPhoto | null>(null);
  useEffect(() => {
    if (!tripId || !recId || !enabled) {
      setPhoto(null);
      return;
    }
    let alive = true;
    void fetchOne(tripId, recId).then((m) => {
      if (alive) setPhoto(m?.photo ? { recId, url: m.photo, authors: m.authors } : null);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetchOne is a stable server fn wrapper
  }, [tripId, recId, enabled]);
  return photo;
}

/** "Google Maps · author" line required with a Places photo. */
export function PhotoCredit({ authors, className = "" }: { authors: HeroPhoto["authors"]; className?: string }) {
  return (
    <span className={className}>
      Google Maps
      {authors.map((a, i) => (
        <span key={i}>
          {" · "}
          {a.uri?.startsWith("https://") ? (
            <a href={a.uri} target="_blank" rel="noreferrer" className="underline">{a.name}</a>
          ) : (
            a.name
          )}
        </span>
      ))}
    </span>
  );
}

type Tile = { status: "loading" | "ready" | "none"; media?: Media };

/**
 * The "בחר תמונה" gallery: one tile per candidate (heroCandidates), photos fetched when the
 * sheet opens, three at a time. The first tile is the destination background (no photo).
 */
export function HeroGallery({
  cache,
  tripId,
  candidates,
  selected,
  themeBackground,
  themeEmoji,
  onSelect,
  cover,
}: {
  cache: MediaCache;
  tripId: string;
  candidates: readonly VisitRec[];
  selected: string | null;
  themeBackground: string;
  themeEmoji: string;
  onSelect: (choice: HeroPhoto | null) => void;
  /** The trip's uploaded cover (shared by all members); it wins over the choices below. */
  cover?: CoverControls;
}) {
  const fetchOne = useMediaFetcher(cache);
  const [tiles, setTiles] = useState<Record<string, Tile>>({});
  // Keyed by the ids, not the array: a refetch of the summary must not request the photos again.
  const ids = candidates.map((c) => c.id).join(",");

  useEffect(() => {
    let alive = true;
    const queue = ids ? ids.split(",") : [];
    setTiles(Object.fromEntries(queue.map((id) => [id, { status: "loading" } as Tile])));
    const worker = async () => {
      for (let id = queue.shift(); id && alive; id = queue.shift()) {
        const m = await fetchOne(tripId, id);
        if (!alive) return;
        setTiles((t) => ({ ...t, [id]: m?.photo ? { status: "ready", media: m } : { status: "none" } }));
      }
    };
    void Promise.all([worker(), worker(), worker()]);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fetch once per opening
  }, [tripId, ids]);

  const shown = candidates.filter((c) => tiles[c.id]?.status !== "none");
  const allDone = candidates.every((c) => tiles[c.id] && tiles[c.id].status !== "loading");

  const tileCls = "relative aspect-[4/3] min-h-11 w-full overflow-hidden rounded-xl border-2 text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)]";
  const hasCover = !!cover?.path;
  return (
    <div className="flex flex-col gap-3 pb-2" data-testid="hero-gallery">
      {cover && <CoverSection cover={cover} />}
      <p className="text-[13px] text-muted-foreground">
        תמונות מגוגל של אטרקציות שביקרתם או שהיו במסלול.
        {hasCover ? " כל עוד יש תמונה שהועלתה, היא מוצגת במקומן." : ""}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => onSelect(null)}
          aria-pressed={!selected && !hasCover}
          data-testid="hero-option-theme"
          className={`${tileCls} ${!selected && !hasCover ? "border-[color:var(--accent)]" : "border-transparent"}`}
          style={{ background: themeBackground }}
        >
          <span className="absolute inset-0 flex items-center justify-center text-4xl opacity-60" aria-hidden>{themeEmoji}</span>
          <span className="absolute inset-x-0 bottom-0 bg-black/45 px-2 py-1 text-[12px] font-medium text-white">רקע לפי היעד</span>
          {!selected && !hasCover && <SelectedMark />}
        </button>
        {shown.map((c) => {
          const t = tiles[c.id];
          const on = selected === c.id && !hasCover;
          const media = t?.media;
          return (
            <button
              key={c.id}
              type="button"
              disabled={t?.status !== "ready"}
              aria-pressed={on}
              data-testid="hero-option"
              onClick={() => media?.photo && onSelect({ recId: c.id, url: media.photo, authors: media.authors })}
              className={`${tileCls} bg-muted ${on ? "border-[color:var(--accent)]" : "border-transparent"}`}
            >
              {media?.photo ? (
                <img src={media.photo} alt="" className="absolute inset-0 h-full w-full object-cover" referrerPolicy="no-referrer" />
              ) : (
                <span className="absolute inset-0 flex items-center justify-center" role="status">
                  <Loader2 className="animate-spin text-muted-foreground" size={18} aria-label="טוען תמונה" />
                </span>
              )}
              <span className="absolute inset-x-0 bottom-0 truncate bg-black/45 px-2 py-1 text-[12px] font-medium text-white">{c.name}</span>
              {on && <SelectedMark />}
            </button>
          );
        })}
      </div>
      {allDone && shown.length === 0 && (
        <p className="text-[13px] text-muted-foreground" role="status">
          {candidates.length === 0 ? "אין עדיין אטרקציות מגוגל שביקרתם או שבמסלול." : "לא נמצאו תמונות בגוגל למקומות האלה."}
        </p>
      )}
      <p className="text-[11px] text-muted-foreground">התמונות מ-Google Maps. נשמרת רק הבחירה, במכשיר הזה.</p>
    </div>
  );
}

function SelectedMark() {
  return (
    <span className="absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-[color:var(--accent)] text-white" aria-hidden>
      <Check size={14} />
    </span>
  );
}

export type CoverControls = {
  path: string | null;
  url: string | null;
  busy: "upload" | "remove" | null;
  onUpload: (file: File) => void;
  onRemove: () => void;
};

/** "העלה תמונה מהגלריה" / "הסר תמונה": the trip's own cover, shared with every member. */
function CoverSection({ cover }: { cover: CoverControls }) {
  const btn =
    "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-4 text-[14px] font-medium focus-within:ring-2 focus-within:ring-[color:var(--accent)] disabled:opacity-50";
  return (
    <section className="flex flex-col gap-2 rounded-2xl border border-border p-3" aria-label="תמונה משלכם" data-testid="cover-section">
      <div className="flex items-center gap-3">
        <div className="relative h-16 w-20 shrink-0 overflow-hidden rounded-xl bg-muted" aria-hidden>
          {cover.url ? (
            <img src={cover.url} alt="" className="absolute inset-0 h-full w-full object-cover" data-testid="cover-thumb" />
          ) : cover.path ? (
            <span className="absolute inset-0 flex items-center justify-center">
              <Loader2 className="animate-spin text-muted-foreground" size={16} />
            </span>
          ) : (
            <span className="absolute inset-0 flex items-center justify-center text-muted-foreground">
              <ImagePlus size={22} />
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold">תמונה משלכם</p>
          <p className="text-[12px] text-muted-foreground">
            {cover.path ? "מוצגת לכל המשתתפים בטיול." : "תמונה מהגלריה בטלפון, לכל המשתתפים בטיול."}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <label
          className={`${btn} cursor-pointer bg-[color:var(--accent)] text-[color:var(--accent-foreground)] ${cover.busy ? "pointer-events-none opacity-50" : ""}`}
          data-testid="cover-upload"
        >
          {cover.busy === "upload" ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Upload size={16} aria-hidden />}
          {cover.path ? "החלף תמונה מהגלריה" : "העלה תמונה מהגלריה"}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={!!cover.busy}
            data-testid="cover-input"
            onChange={(e) => {
              const f = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (f) cover.onUpload(f);
            }}
          />
        </label>
        {cover.path && (
          <button type="button" onClick={cover.onRemove} disabled={!!cover.busy} className={`${btn} border border-border bg-card text-foreground`} data-testid="cover-remove">
            {cover.busy === "remove" ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Trash2 size={16} aria-hidden />}
            הסר תמונה
          </button>
        )}
      </div>
    </section>
  );
}
