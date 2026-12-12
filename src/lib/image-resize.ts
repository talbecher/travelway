/**
 * Browser-only: shrinks a picked photo to a JPEG before upload (trip cover). Width at most
 * COVER_MAX_WIDTH, ratio kept, never enlarged, quality COVER_JPEG_QUALITY. EXIF orientation is
 * applied when decoding: createImageBitmap(file, { imageOrientation: "from-image" }) where
 * supported, else an <img>, which browsers draw already rotated (CSS image-orientation default).
 * Transparent areas (PNG) become white, as a JPEG has no alpha.
 */
import { COVER_JPEG_QUALITY, COVER_MAX_INPUT_BYTES, COVER_MAX_WIDTH, coverResize } from "./trip-cover";

type Decoded = { source: CanvasImageSource; width: number; height: number; close: () => void };

async function decode(file: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      /* option not supported or format not decodable this way: use an <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.decoding = "async";
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("לא ניתן לקרוא את התמונה"));
      el.src = url;
    });
    return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

export async function resizeToJpeg(
  file: Blob,
  opts: { maxWidth?: number; quality?: number } = {},
): Promise<{ blob: Blob; width: number; height: number }> {
  if (!file.type.startsWith("image/")) throw new Error("זה לא קובץ תמונה");
  if (file.size > COVER_MAX_INPUT_BYTES) throw new Error("התמונה גדולה מדי");
  const img = await decode(file);
  try {
    if (!img.width || !img.height) throw new Error("לא ניתן לקרוא את התמונה");
    const size = coverResize(img.width, img.height, opts.maxWidth ?? COVER_MAX_WIDTH);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("canvas unavailable");
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, size.width, size.height);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img.source, 0, 0, size.width, size.height);
    const blob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("יצירת התמונה נכשלה"))), "image/jpeg", opts.quality ?? COVER_JPEG_QUALITY),
    );
    return { blob, width: size.width, height: size.height };
  } finally {
    img.close();
  }
}
