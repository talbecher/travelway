/**
 * Save a generated file on the device: the system share sheet when it can take
 * files (iOS Safari, Android), otherwise a normal download through a Blob URL
 * and a temporary <a download>. Browser-only; call it from a click handler so
 * the share sheet has the user activation it needs.
 */
export type SaveResult = "shared" | "downloaded" | "cancelled";

function download(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Give the browser time to start the download before the URL is released.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/**
 * Shares or downloads `blob` as `fileName`. A user closing the share sheet is
 * "cancelled", not an error. Any other share failure falls back to a download;
 * only a failed download throws.
 */
export async function saveOrShareFile(blob: Blob, fileName: string, title?: string): Promise<SaveResult> {
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  let file: File | null = null;
  try {
    file = new File([blob], fileName, { type: blob.type });
  } catch {
    file = null;
  }
  if (file && nav?.canShare && nav.share) {
    let canShare = false;
    try {
      canShare = nav.canShare({ files: [file] });
    } catch {
      canShare = false;
    }
    if (canShare) {
      try {
        await nav.share({ files: [file], title: title ?? fileName });
        return "shared";
      } catch (e) {
        if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
        // NotAllowedError / unsupported type etc.: fall back to a download below.
      }
    }
  }
  download(blob, fileName);
  return "downloaded";
}
