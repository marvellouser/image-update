/**
 * Client-only PNG export helper (F-006).
 *
 * Turns an already-rendered `<canvas>` into a downloaded PNG file. Fully
 * client-side: `canvas.toBlob` -> `URL.createObjectURL` -> a temporary
 * `<a download>` click -> `URL.revokeObjectURL`. No network is touched
 * (HARD constraint #3).
 *
 * The caller is responsible for compositing a clean (box-free) frame onto the
 * canvas BEFORE calling this; this helper only reads the pixels that are
 * currently on the canvas.
 */

/** Build a default `edited-<timestamp>.png` filename. */
export function defaultExportFilename(now: Date = new Date()): string {
  // Compact, filesystem-safe timestamp: YYYYMMDD-HHMMSS.
  const pad = (n: number): string => String(n).padStart(2, "0");
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `edited-${stamp}.png`;
}

/**
 * Read a PNG blob from `canvas` (no DOM side effects). Rejects if the browser
 * yields a `null` blob. Kept separate so the blob-producing step is testable
 * in isolation.
 */
export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("canvas.toBlob produced no blob"));
      }
    }, "image/png");
  });
}

/**
 * Trigger a browser download of `blob` as `filename` via a temporary anchor.
 * The object URL is always revoked afterwards to avoid leaks.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    // Some browsers require the anchor to be in the document to honor a
    // programmatic click; append/remove keeps the DOM clean.
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * End-to-end: capture the current canvas pixels as PNG and download them.
 * Returns the produced {@link Blob} for callers that want to assert on it.
 */
export async function exportCanvasToPng(
  canvas: HTMLCanvasElement,
  filename: string = defaultExportFilename(),
): Promise<Blob> {
  const blob = await canvasToPngBlob(canvas);
  downloadBlob(blob, filename);
  return blob;
}
