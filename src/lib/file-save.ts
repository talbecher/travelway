/**
 * Hand a generated file to the device. Browser-only; call the actions from a
 * click handler so the share sheet has the user activation it needs.
 *
 * There is no "open in another app" here on purpose: a web page cannot pass a
 * file to Sheets/Excel except through the share sheet. Opening a CSV Blob URL
 * (window.open or <a target="_blank">) only downloads it again in Chromium,
 * the same as "save".
 */
export type ShareResult = "shared" | "cancelled";

/** Wraps the bytes as a File (the share sheet takes files, not blobs); null where File is missing. */
export function makeFile(blob: Blob, fileName: string): File | null {
  try {
    return new File([blob], fileName, { type: blob.type });
  } catch {
    return null;
  }
}

/** Whether the system share sheet accepts this file (iOS Safari, Android Chrome). */
export function canShareFile(file: File | null): file is File {
  if (!file || typeof navigator === "undefined" || !navigator.share || !navigator.canShare) return false;
  try {
    return navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/** Opens the share sheet. Closing it is "cancelled", not an error; anything else throws. */
export async function shareFile(file: File, title?: string): Promise<ShareResult> {
  try {
    await navigator.share({ files: [file], title: title ?? file.name });
    return "shared";
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
    throw e;
  }
}

/** A normal download through a Blob URL and a temporary <a download>. */
export function downloadFile(blob: Blob, fileName: string): void {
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

/** Whether the async clipboard can take text here (secure context, supported browser). */
export function canCopyText(): boolean {
  return typeof navigator !== "undefined" && typeof navigator.clipboard?.writeText === "function";
}

/** Whether the app runs inside an iframe, where sharing and downloads are restricted. */
export function isEmbedded(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.self !== window.top;
  } catch {
    // Cross-origin parent: reading window.top threw, so we are framed.
    return true;
  }
}
