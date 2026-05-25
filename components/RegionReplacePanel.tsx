"use client";

import { useCallback } from "react";
import ImageUpload, { type ImageDims } from "@/components/ImageUpload";
import type { Region } from "@/lib/types";

/**
 * F-005 region-replace. When a region is selected, this panel lets the user
 * upload a replacement image. The chosen file's object URL is decoded into an
 * `HTMLImageElement` and emitted upward via `onReplace`; the page stores it in
 * a `Map<index, HTMLImageElement>` and `CanvasEditor.redraw` composites it
 * scale-fit into the region bbox (lib/canvas.drawImageToFit).
 *
 * Pure controlled UI: it owns no persistent state. All editing is client-side
 * — no network (HARD constraint #3). Image decoding uses the browser `Image`
 * decoder on an in-memory object URL.
 */
export interface RegionReplacePanelProps {
  /** Index of the target region in `Analysis.regions` (selection source-of-truth). */
  index: number;
  /** The analysis-detected region being replaced (provides the description/bbox). */
  region: Region;
  /** Whether a replacement image is currently applied to this region. */
  hasReplacement?: boolean;
  /**
   * Emitted once the uploaded replacement image has decoded. The page stores
   * `img` in its `regionImages` Map keyed by `index`.
   */
  onReplace: (index: number, img: HTMLImageElement) => void;
  /** Emitted to drop any replacement applied to this region. */
  onClear?: (index: number) => void;
}

/**
 * Decode an object URL into an `HTMLImageElement`. Resolves with the loaded
 * image, or `null` on decode failure (e.g. jsdom) so callers can no-op.
 */
function decodeImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

export default function RegionReplacePanel({
  index,
  region,
  hasReplacement = false,
  onReplace,
  onClear,
}: RegionReplacePanelProps) {
  // Reuse ImageUpload to pick the replacement file; decode then emit upward.
  const handleSelect = useCallback(
    async (_file: File, objectUrl: string, _dims: ImageDims) => {
      const img = await decodeImage(objectUrl);
      if (img) {
        onReplace(index, img);
      }
    },
    [index, onReplace],
  );

  const handleClear = useCallback(() => {
    onClear?.(index);
  }, [index, onClear]);

  return (
    <section
      aria-label="Replace region"
      data-testid="region-replace-panel"
    >
      <h2>Replace region</h2>
      <p>{region.description}</p>
      <ImageUpload onSelect={handleSelect} />
      {hasReplacement && onClear && (
        <button type="button" onClick={handleClear}>
          Remove replacement
        </button>
      )}
    </section>
  );
}
