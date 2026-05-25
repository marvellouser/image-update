/**
 * Shared domain model for the image editor.
 *
 * These interfaces mirror the guidance specification §5 Analysis JSON Schema
 * verbatim so that the parsed CLI output (`JSON.parse(...)`) is directly
 * assignable to `Analysis` without any field remapping.
 */

/** Pixel-coordinate rectangle. Origin is the top-left corner. */
export interface Bbox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Horizontal text alignment as reported by the analysis. */
export type TextAlign = "left" | "center" | "right";

/**
 * A single recognized text run in the image. Drives the "edit text" feature:
 * cover the old glyphs (edge-sampled background fill) then redraw using
 * `approx_font_px` / `color_hex` / `align`.
 */
export interface TextBlock {
  /** The recognized text content. */
  content: string;
  /** Bounding box of the text run, in image pixels. */
  bbox: Bbox;
  /** Estimated font size in pixels. */
  approx_font_px: number;
  /** Estimated fill color as a `#RRGGBB` hex string. */
  color_hex: string;
  /** Horizontal alignment of the text within its bbox. */
  align: TextAlign;
  /** Optional human-readable label (e.g. "main title"). */
  description?: string;
}

/**
 * A rectangular region that can be replaced with a user-uploaded image.
 * Drives the "replace region" feature.
 */
export interface Region {
  /** Bounding box of the replaceable region, in image pixels. */
  bbox: Bbox;
  /** Human-readable description of what occupies the region. */
  description: string;
}

/**
 * The full multimodal analysis result for one image, as returned by the
 * Claude CLI and parsed by the backend (guidance §5).
 */
export interface Analysis {
  /** Source image width in pixels. */
  width: number;
  /** Source image height in pixels. */
  height: number;
  /** Recognized text blocks. */
  texts: TextBlock[];
  /** Replaceable regions. */
  regions: Region[];
  /** One-sentence description of the whole image. */
  summary: string;
}

/**
 * Client-side, non-destructive override for an edited text block. Held in a
 * Map keyed by the text block's index/id and applied during canvas redraw so
 * the base image and original analysis remain intact and replayable.
 *
 * Each field other than `id` is optional: only the user-changed properties
 * override the analysis-derived defaults.
 */
export interface TextEdit {
  /** Identifier of the target text block (e.g. its index in `Analysis.texts`). */
  id: string;
  /** Overridden text content. */
  content?: string;
  /** Overridden font size in pixels. */
  fontPx?: number;
  /** Overridden fill color as a `#RRGGBB` hex string. */
  colorHex?: string;
  /** Overridden x position (image pixels) for fine-tuning. */
  x?: number;
  /** Overridden y position (image pixels) for fine-tuning. */
  y?: number;
}
