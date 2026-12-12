/**
 * The "שתף סיכום" image: a 1080×1350 PNG drawn with the Canvas API (no library).
 * Browser-only for drawing; the text layout helpers at the top are pure and unit-tested.
 *
 * No map (tile servers do not allow reading pixels back). The hero background is the trip's
 * destination theme (getDestinationTheme), or the trip's uploaded cover / the picked Google photo.
 * The photo is loaded with crossOrigin="anonymous", else fetched as a Blob (CORS mode) and decoded
 * with createImageBitmap; a server without CORS fails both, so the canvas is never tainted and
 * the theme background is drawn instead. Text is drawn with direction "rtl";
 * numbers, money and dates are drawn LTR so "~" and "₪" stay in place.
 */
import { dayCountLabel, formatTripDates, kmNumber, type TripSummary } from "./trip-summary";

export const IMAGE_WIDTH = 1080;
export const IMAGE_HEIGHT = 1350;

export type ImagePalette = {
  background: string;
  card: string;
  foreground: string;
  muted: string;
  accent: string;
  accentDark: string;
  star: string;
  starEmpty: string;
};

/** The app's light / dark tokens (styles.css), as literal colors for the canvas. */
export const PALETTES: Record<"light" | "dark", ImagePalette> = {
  light: { background: "#FAF7F2", card: "#FFFFFF", foreground: "#1C1917", muted: "#6B635B", accent: "#E8614D", accentDark: "#9E3A2B", star: "#F2A93B", starEmpty: "#E4DDD3" },
  dark: { background: "#191713", card: "#252220", foreground: "#F5F0EB", muted: "#A8A09A", accent: "#EE6552", accentDark: "#7A2E22", star: "#F2B24C", starEmpty: "#3A3530" },
};

export const IMAGE_FONT = `"Inter", "Noto Sans Hebrew", "Arial Hebrew", "Segoe UI", system-ui, sans-serif`;

// ---------------------------------------------------------------- pure layout

/**
 * Greedy word wrap into at most `maxLines` lines; the last kept line gets "…" when text is cut.
 * A single word wider than the line is cut with "…".
 */
export function wrapLines(text: string, maxWidth: number, measure: (s: string) => number, maxLines = 2): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  let i = 0;
  for (; i < words.length; i++) {
    const next = cur ? `${cur} ${words[i]}` : words[i];
    if (measure(next) <= maxWidth || !cur) {
      cur = next;
      continue;
    }
    lines.push(cur);
    cur = words[i];
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && cur) {
    lines.push(cur);
    cur = "";
    i = words.length;
  }
  const cut = i < words.length || cur !== "";
  return lines.map((l, idx) => (idx === lines.length - 1 && cut ? ellipsize(l, maxWidth, measure, true) : ellipsize(l, maxWidth, measure)));
}

/** Shortens to fit with "…"; `force` always appends it. */
export function ellipsize(text: string, maxWidth: number, measure: (s: string) => number, force = false): string {
  if (!force && measure(text) <= maxWidth) return text;
  let t = text;
  while (t.length > 0 && measure(`${t}…`) > maxWidth) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** The four big numbers, shared by the page and the image. */
export function summaryStats(s: TripSummary): Array<{ value: string; label: string }> {
  return [
    { value: String(s.daysCounted), label: s.daysCounted === 1 ? "יום" : "ימים" },
    { value: String(s.cities.length), label: s.cities.length === 1 ? "עיר" : "ערים" },
    { value: String(s.visited.length), label: "מקומות שביקרנו" },
    { value: kmNumber(s.km), label: "ק״מ בקירוב" },
  ];
}

/**
 * The colors of a CSS linear-gradient(...) in order ("#rgb", "#rrggbb", "#rrggbbaa", rgb()/rgba()).
 * The angle is ignored; fewer than two colors gives the fallback pair.
 */
export function gradientStops(css: string | null | undefined, fallback: [string, string] = ["#1a1614", "#E8614D22"]): string[] {
  const found = (css ?? "").match(/#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)/g) ?? [];
  return found.length >= 2 ? found : fallback;
}

// ---------------------------------------------------------------- drawing

function loadImage(url: string, timeoutMs = 5000): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.decoding = "async";
    const timer = setTimeout(() => resolve(null), timeoutMs);
    img.onload = () => { clearTimeout(timer); resolve(img.naturalWidth > 0 ? img : null); };
    img.onerror = () => { clearTimeout(timer); resolve(null); };
    img.src = url;
  });
}

/** Waits for the page fonts (Inter + the Hebrew fallback) so the first draw is not in a default font. */
async function fontsReady(): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  try {
    await Promise.all([
      document.fonts.load(`700 72px ${IMAGE_FONT}`, "אבג 123"),
      document.fonts.load(`500 32px ${IMAGE_FONT}`, "אבג 123"),
    ]);
    await document.fonts.ready;
  } catch {
    /* draw with whatever is available */
  }
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function star(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, color: string) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rad = i % 2 === 0 ? r : r * 0.45;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const x = cx + rad * Math.cos(a), y = cy + rad * Math.sin(a);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
}

/** A decoded hero photo: an <img> loaded with CORS, or an ImageBitmap from a fetched Blob. */
type Photo = { source: CanvasImageSource; width: number; height: number };

/**
 * Second try when the CORS <img> load failed: fetch the bytes (CORS mode) into a Blob and decode
 * them with createImageBitmap. Pixels from a successful CORS fetch never taint the canvas. A
 * server without CORS fails here too, and the picture is drawn without the photo.
 */
async function loadViaFetch(url: string, timeoutMs = 8000): Promise<Photo | null> {
  if (typeof createImageBitmap !== "function" || typeof fetch !== "function") return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { mode: "cors", credentials: "omit", signal: ctrl.signal });
    if (!res.ok) return null;
    const bmp = await createImageBitmap(await res.blob());
    return bmp.width > 0 ? { source: bmp, width: bmp.width, height: bmp.height } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function loadPhoto(url: string): Promise<Photo | null> {
  const img = await loadImage(url);
  if (img) return { source: img, width: img.naturalWidth, height: img.naturalHeight };
  return loadViaFetch(url);
}

function drawCover(ctx: CanvasRenderingContext2D, img: Photo, w: number, h: number) {
  const scale = Math.max(w / img.width, h / img.height);
  const sw = w / scale, sh = h / scale;
  ctx.drawImage(img.source, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, 0, 0, w, h);
}

function text(ctx: CanvasRenderingContext2D, s: string, x: number, y: number, o: { size: number; weight?: number; color: string; align?: CanvasTextAlign; dir?: CanvasDirection }) {
  ctx.font = `${o.weight ?? 400} ${o.size}px ${IMAGE_FONT}`;
  ctx.fillStyle = o.color;
  ctx.direction = o.dir ?? "rtl";
  ctx.textAlign = o.align ?? "right";
  ctx.fillText(s, x, y);
}

export type HeroStyle = { gradient: string; pattern?: string | null };

function draw(ctx: CanvasRenderingContext2D, s: TripSummary, p: ImagePalette, photo: Photo | null, hero: HeroStyle | null) {
  const W = IMAGE_WIDTH, H = IMAGE_HEIGHT, PAD = 64, R = W - PAD;
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = p.background;
  ctx.fillRect(0, 0, W, H);

  // Hero: the picked photo with a dark shade, or the destination-theme gradient.
  const HERO = 420;
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, HERO);
  ctx.clip();
  if (photo) {
    drawCover(ctx, photo, W, HERO);
    const shade = ctx.createLinearGradient(0, 0, 0, HERO);
    shade.addColorStop(0, "rgba(0,0,0,0.25)");
    shade.addColorStop(1, "rgba(0,0,0,0.72)");
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, HERO);
  } else {
    // Like CSS "135deg": from the top-left corner to the bottom-right one. The first color is
    // also the base, so translucent stops (#e8614d22) sit on it as they do on the page.
    const stops = gradientStops(hero?.gradient);
    ctx.fillStyle = stops[0];
    ctx.fillRect(0, 0, W, HERO);
    const g = ctx.createLinearGradient(0, 0, W, HERO);
    stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, HERO);
    if (hero?.pattern) {
      ctx.globalAlpha = 0.18;
      ctx.font = `200px ${IMAGE_FONT}`;
      ctx.direction = "ltr";
      ctx.textAlign = "left";
      ctx.fillText(hero.pattern, 48, 250);
      ctx.globalAlpha = 1;
    }
  }
  ctx.restore();

  const label = s.phase === "during" ? "סיכום עד עכשיו" : "סיכום הטיול";
  text(ctx, label, R, 100, { size: 32, weight: 600, color: "rgba(255,255,255,0.85)" });
  ctx.font = `700 76px ${IMAGE_FONT}`;
  ctx.direction = "rtl";
  const titleLines = wrapLines(s.title, W - PAD * 2, (t) => ctx.measureText(t).width, 2);
  let y = titleLines.length > 1 ? 190 : 235;
  for (const line of titleLines) {
    text(ctx, line, R, y, { size: 76, weight: 700, color: "#FFFFFF" });
    y += 86;
  }
  const sub = [s.destination, dayCountLabel(s.tripDays)].filter(Boolean).join(" · ");
  text(ctx, sub, R, 350, { size: 36, weight: 500, color: "#FFFFFF" });
  const dates = formatTripDates(s.start, s.end);
  if (dates) text(ctx, dates, PAD, 350, { size: 34, weight: 500, color: "rgba(255,255,255,0.9)", dir: "ltr", align: "left" });

  // 2×2 numbers.
  const GAP = 20, TW = (W - PAD * 2 - GAP) / 2, TH = 136, TOP = HERO + 32;
  summaryStats(s).forEach((st, i) => {
    const col = i % 2, row = Math.floor(i / 2);
    const x = R - TW - col * (TW + GAP);
    const ty = TOP + row * (TH + GAP);
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.08)";
    ctx.shadowBlur = 18;
    ctx.shadowOffsetY = 4;
    roundRect(ctx, x, ty, TW, TH, 28);
    ctx.fillStyle = p.card;
    ctx.fill();
    ctx.restore();
    text(ctx, st.value, x + TW / 2, ty + 74, { size: 64, weight: 700, color: p.accent, dir: "ltr", align: "center" });
    text(ctx, st.label, x + TW / 2, ty + 116, { size: 30, weight: 500, color: p.muted, align: "center" });
  });
  y = TOP + TH * 2 + GAP + 64;

  // City chain.
  if (s.route.length > 0) {
    text(ctx, "המסלול", R, y, { size: 30, weight: 700, color: p.muted });
    y += 52;
    ctx.font = `600 40px ${IMAGE_FONT}`;
    ctx.direction = "rtl";
    const chain = wrapLines(s.route.map((r) => r.city).join(" ← "), W - PAD * 2, (t) => ctx.measureText(t).width, 2);
    for (const line of chain) {
      text(ctx, line, R, y, { size: 40, weight: 600, color: p.foreground });
      y += 52;
    }
    y += 12;
  }

  // Best three.
  const best = s.best.slice(0, 3);
  if (best.length > 0 && y < H - 220) {
    text(ctx, "הכי טובים", R, y, { size: 30, weight: 700, color: p.muted });
    y += 20;
    const STARS_W = 5 * 34;
    for (const b of best) {
      if (y + 66 > H - 84) break;
      roundRect(ctx, PAD, y, W - PAD * 2, 66, 20);
      ctx.fillStyle = p.card;
      ctx.fill();
      ctx.font = `600 36px ${IMAGE_FONT}`;
      ctx.direction = "rtl";
      const room = W - PAD * 2 - STARS_W - 72;
      const cityPart = b.city ? ` · ${b.city}` : "";
      const name = ellipsize(`${b.name}${cityPart}`, room, (t) => ctx.measureText(t).width);
      text(ctx, name, R - 28, y + 45, { size: 36, weight: 600, color: p.foreground });
      for (let k = 0; k < 5; k++) star(ctx, PAD + 34 + k * 34, y + 33, 14, k < (b.rating ?? 0) ? p.star : p.starEmpty);
      y += 76;
    }
  }

  // Footer.
  text(ctx, "TravelWay", W / 2, H - 40, { size: 32, weight: 700, color: p.accent, dir: "ltr", align: "center" });
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("empty image"))), "image/png");
    } catch (e) {
      reject(e);
    }
  });
}

/**
 * Draws the share image and returns it as PNG. The hero photo is optional: if it cannot be
 * loaded with CORS (or reading the canvas back fails anyway), the image is drawn without it.
 */
export async function renderSummaryImage(
  s: TripSummary,
  opts: { theme: "light" | "dark"; hero?: HeroStyle | null; photoUrl?: string | null },
): Promise<{ blob: Blob; withPhoto: boolean }> {
  const hero = opts.hero ?? null;
  await fontsReady();
  const canvas = document.createElement("canvas");
  canvas.width = IMAGE_WIDTH;
  canvas.height = IMAGE_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("canvas unavailable");
  const palette = PALETTES[opts.theme];
  const photo = opts.photoUrl ? await loadPhoto(opts.photoUrl) : null;
  draw(ctx, s, palette, photo, hero);
  try {
    return { blob: await toBlob(canvas), withPhoto: !!photo };
  } catch (e) {
    if (!photo) throw e;
    // Tainted after all: draw again on a clean canvas without the photo.
    const clean = document.createElement("canvas");
    clean.width = IMAGE_WIDTH;
    clean.height = IMAGE_HEIGHT;
    const c2 = clean.getContext("2d");
    if (!c2) throw e;
    draw(c2, s, palette, null, hero);
    return { blob: await toBlob(clean), withPhoto: false };
  }
}

/** "travelway-summary-<title>.png", safe for file systems. */
export function summaryFileName(title: string): string {
  const safe = title.replace(/[\\/:*?"<>|\s]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `travelway-summary${safe ? `-${safe}` : ""}.png`;
}
