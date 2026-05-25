"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  type CSSProperties,
} from "react";
import type { Analysis, TextBlock, TextEdit } from "@/lib/types";
import { drawImageToFit, pointInBbox, sampleEdgeColor } from "@/lib/canvas";
import { canvasToPngBlob } from "@/lib/exportCanvas";

/**
 * Discriminated selection of a single overlay box. `kind` distinguishes the
 * two overlay collections; `index` is the position within
 * `analysis.texts` (for `text`) or `analysis.regions` (for `region`).
 *
 * Selection is owned by `app/page.tsx` (single source of truth, planning-notes
 * N+1 decision) and passed down as `selected`; the editor only emits change
 * requests via `onSelectionChange`.
 */
export interface Selection {
  kind: "text" | "region";
  index: number;
}

/**
 * Imperative handle exposed via `ref` for IMPL-007 export. Wraps the live
 * `<canvas>` element plus a clean-export method so callers can obtain a
 * box-free PNG without reaching into render internals.
 */
export interface CanvasEditorHandle {
  /** The underlying `<canvas>` element (full-resolution composited pixels). */
  readonly canvas: HTMLCanvasElement | null;
  /**
   * Render a CLEAN frame (base image + applied text edits, but WITHOUT the
   * selection/highlight overlay strokes), capture it as a PNG `Blob`, then
   * restore the interactive (overlay-included) frame. Resolves the blob.
   *
   * Guarantees a box-free export: overlays are strokes drawn only when
   * `includeOverlays` is true, and `exportPng` redraws with it false before
   * `toBlob` runs.
   */
  exportPng(): Promise<Blob>;
}

export interface CanvasEditorProps {
  /** Object URL (or any image src) of the uploaded base image. */
  imageUrl: string;
  /** Natural pixel dimensions; used as a fallback before analysis arrives. */
  dims: { width: number; height: number };
  /** Latest analysis, or `null` while loading. Drives the overlay boxes. */
  analysis: Analysis | null;
  /** Currently selected box (owned by the page), or `null` for none. */
  selected: Selection | null;
  /**
   * Requests a selection change. `next` is the clicked box, or `null` when the
   * user clicks empty canvas (clears selection).
   */
  onSelectionChange: (next: Selection | null) => void;
  /**
   * Non-destructive text edits keyed by the text block's index in
   * `analysis.texts` (F-004). Applied during `redraw()` over the base image:
   * each edited block has its original bbox covered with an edge-sampled fill,
   * then the new text drawn with the overridden font/color/position. Omit (or
   * pass an empty Map) for no edits. The base image is never mutated, so edits
   * are fully replayable.
   */
  edits?: Map<number, TextEdit>;
  /**
   * Non-destructive region replacements (F-005) keyed by the region's index in
   * `analysis.regions`. Each replacement image is composited scale-fit into its
   * region bbox via `drawImageToFit` during `redraw()`, layered over the base
   * image and before the overlay boxes. Like text edits, region composites are
   * part of the clean-export path (`includeOverlays=false`), so the exported
   * PNG contains the replacements but no boxes. The base image is never
   * mutated. Omit (or pass an empty Map) for no replacements.
   */
  regionImages?: Map<number, HTMLImageElement>;
}

/**
 * Compute the canvas baseline y for a redrawn text block. Canvas `fillText`
 * uses the text baseline as the y origin; analysis bboxes are top-left. We
 * place the baseline near the bottom of a single-line box approximated from the
 * font size, which keeps the glyphs visually inside the original bbox.
 *
 * Exported as a pure helper so the edit-math stays unit-testable without a DOM.
 */
export function textBaselineY(topY: number, fontPx: number): number {
  // ~0.8 of the em-box sits above the baseline for common sans-serif fonts.
  return topY + fontPx * 0.8;
}

/** The effective (default-or-overridden) draw params for an edited text block. */
export interface ResolvedTextEdit {
  content: string;
  fontPx: number;
  colorHex: string;
  align: CanvasTextAlign;
  x: number;
  y: number;
}

/**
 * Merge a `TextEdit` override onto its source `TextBlock`, producing the final
 * draw parameters. Pure & DOM-free for testability.
 */
export function resolveTextEdit(
  block: TextBlock,
  edit: TextEdit,
): ResolvedTextEdit {
  return {
    content: edit.content ?? block.content,
    fontPx: edit.fontPx ?? block.approx_font_px,
    colorHex: edit.colorHex ?? block.color_hex,
    align: block.align,
    x: edit.x ?? block.bbox.x,
    y: edit.y ?? block.bbox.y,
  };
}

/** Stroke styling for the overlay boxes, distinguishing texts from regions. */
const TEXT_STROKE = "#2563eb"; // blue
const REGION_STROKE = "#16a34a"; // green
const SELECTED_STROKE = "#f59e0b"; // amber, used for the selected box
const BASE_LINE_WIDTH = 2;
const SELECTED_LINE_WIDTH = 4;

/**
 * F-003 analysis-overlay. A client-only canvas that draws the uploaded image as
 * the bottom layer at the analysis-reported pixel dimensions, then overlays a
 * clickable highlight rectangle for every detected text block and region.
 *
 * The canvas keeps its intrinsic size equal to the analysis (or natural) pixel
 * space, so analysis bboxes are drawn 1:1; clicks are mapped back through the
 * `getBoundingClientRect` ratio so hit-testing stays correct even when CSS
 * scales the element down for display (risk mitigation in the task JSON).
 *
 * The underlying `<canvas>` element is exposed via `ref` so IMPL-007 can read
 * its pixels for PNG export.
 */
const CanvasEditor = forwardRef<CanvasEditorHandle, CanvasEditorProps>(
  function CanvasEditor(
    {
      imageUrl,
      dims,
      analysis,
      selected,
      onSelectionChange,
      edits,
      regionImages,
    },
    ref,
  ) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    // Decoded base image, kept across redraws so selection changes do not force
    // a re-decode. Reset whenever `imageUrl` changes.
    const imageRef = useRef<HTMLImageElement | null>(null);

    // Intrinsic canvas size: prefer the analysis dimensions (the pixel space the
    // bboxes live in); fall back to the natural dims before analysis arrives.
    const width = analysis?.width ?? dims.width;
    const height = analysis?.height ?? dims.height;

    /**
     * Clear, draw the base image, apply text edits, then (optionally) stroke
     * every overlay box. The selected box is stroked last with a thicker,
     * distinct color so it sits on top.
     *
     * `includeOverlays` controls only the highlight/selection strokes. When
     * false (export path) the composite is the base image + applied text edits
     * with NO boxes — guaranteeing a clean PNG (F-006).
     */
    const redraw = useCallback(
      (includeOverlays = true) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const img = imageRef.current;
      if (img) {
        // Base layer: draw at the full intrinsic size (1:1 with analysis space).
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      }

      if (!analysis) return;

      // F-004 text edits: cover the original glyphs (edge-sampled fill) then
      // redraw the new text. Done BEFORE the highlight boxes so the boxes stay
      // visible on top. Non-destructive: only an in-memory override is read.
      if (edits && edits.size > 0) {
        edits.forEach((edit, i) => {
          const block = analysis.texts[i];
          if (!block) return;
          const { bbox } = block;

          // Cover: fill the original bbox with an edge-sampled background color.
          ctx.fillStyle = sampleEdgeColor(ctx, bbox);
          ctx.fillRect(bbox.x, bbox.y, bbox.w, bbox.h);

          // Redraw: draw the new text with overridden font/color/align/position.
          const resolved = resolveTextEdit(block, edit);
          ctx.font = `${resolved.fontPx}px sans-serif`;
          ctx.fillStyle = resolved.colorHex;
          ctx.textAlign = resolved.align;
          ctx.fillText(
            resolved.content,
            resolved.x,
            textBaselineY(resolved.y, resolved.fontPx),
          );
        });
        // Reset alignment so the default does not leak into later draws.
        ctx.textAlign = "left";
      }

      // F-005 region replacements: composite each uploaded image scale-fit into
      // its region bbox via drawImageToFit, layered over the base image and the
      // text edits but BEFORE the highlight boxes (so the boxes stay visible on
      // top). Non-destructive: only the in-memory regionImages Map is read, and
      // this runs regardless of includeOverlays so the clean export (F-006)
      // contains the replacements but no boxes.
      if (regionImages && regionImages.size > 0) {
        regionImages.forEach((img, i) => {
          const region = analysis.regions[i];
          if (!region) return;
          drawImageToFit(
            ctx,
            img,
            img.naturalWidth,
            img.naturalHeight,
            region.bbox,
          );
        });
      }

      // Overlay highlight/selection boxes. Skipped entirely for a clean export
      // so the captured PNG holds only the base image + applied text edits.
      if (!includeOverlays) return;

      const strokeBox = (
        bbox: { x: number; y: number; w: number; h: number },
        color: string,
        lineWidth: number,
      ): void => {
        ctx.lineWidth = lineWidth;
        ctx.strokeStyle = color;
        ctx.strokeRect(bbox.x, bbox.y, bbox.w, bbox.h);
      };

      analysis.texts.forEach((t, i) => {
        const isSel = selected?.kind === "text" && selected.index === i;
        strokeBox(
          t.bbox,
          isSel ? SELECTED_STROKE : TEXT_STROKE,
          isSel ? SELECTED_LINE_WIDTH : BASE_LINE_WIDTH,
        );
      });

      analysis.regions.forEach((r, i) => {
        const isSel = selected?.kind === "region" && selected.index === i;
        strokeBox(
          r.bbox,
          isSel ? SELECTED_STROKE : REGION_STROKE,
          isSel ? SELECTED_LINE_WIDTH : BASE_LINE_WIDTH,
        );
      });
    },
    [analysis, selected, edits, regionImages],
    );

    /**
     * Expose the live canvas plus a clean-export method. `exportPng` redraws a
     * box-free frame (`includeOverlays=false`), captures a PNG blob, then
     * restores the interactive frame regardless of success/failure.
     */
    useImperativeHandle(
      ref,
      () => ({
        get canvas() {
          return canvasRef.current;
        },
        async exportPng(): Promise<Blob> {
          const canvas = canvasRef.current;
          if (!canvas) {
            throw new Error("CanvasEditor: canvas not mounted");
          }
          // Render the clean (box-free) composite, capture it, then restore
          // the interactive overlays — even if capture throws.
          redraw(false);
          try {
            return await canvasToPngBlob(canvas);
          } finally {
            redraw(true);
          }
        },
      }),
      [redraw],
    );

    // (Re)decode the base image whenever the source changes, then redraw.
    useEffect(() => {
      if (!imageUrl) {
        imageRef.current = null;
        redraw();
        return;
      }
      const img = new Image();
      let cancelled = false;
      img.onload = () => {
        if (cancelled) return;
        imageRef.current = img;
        redraw();
      };
      img.onerror = () => {
        if (cancelled) return;
        // Decode failure (e.g. jsdom): still redraw so overlays appear.
        imageRef.current = null;
        redraw();
      };
      img.src = imageUrl;
      return () => {
        cancelled = true;
      };
    }, [imageUrl, redraw]);

    // Redraw on any analysis/selection/size change.
    useEffect(() => {
      redraw();
    }, [redraw, width, height]);

    /**
     * Map a client-space click to intrinsic canvas (image-pixel) coordinates,
     * then hit-test against the overlay boxes. Texts take priority over regions
     * when overlapping; first match wins. No match clears the selection.
     */
    const handleClick = useCallback(
      (e: React.MouseEvent<HTMLCanvasElement>) => {
        const canvas = canvasRef.current;
        if (!canvas || !analysis) return;

        const rect = canvas.getBoundingClientRect();
        // Guard against a zero-size bounding rect (e.g. unlaid-out element in
        // jsdom): fall back to a 1:1 mapping.
        const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
        const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
        const px = (e.clientX - rect.left) * scaleX;
        const py = (e.clientY - rect.top) * scaleY;

        const textHit = analysis.texts.findIndex((t) =>
          pointInBbox(px, py, t.bbox),
        );
        if (textHit !== -1) {
          onSelectionChange({ kind: "text", index: textHit });
          return;
        }

        const regionHit = analysis.regions.findIndex((r) =>
          pointInBbox(px, py, r.bbox),
        );
        if (regionHit !== -1) {
          onSelectionChange({ kind: "region", index: regionHit });
          return;
        }

        onSelectionChange(null);
      },
      [analysis, onSelectionChange],
    );

    const style: CSSProperties = {
      // Scale down for display while preserving the intrinsic pixel resolution.
      maxWidth: "100%",
      height: "auto",
      display: "block",
      border: "1px solid #e2e8f0",
      cursor: analysis ? "pointer" : "default",
    };

    return (
      <canvas
        ref={canvasRef}
        width={width}
        height={height}
        onClick={handleClick}
        data-testid="canvas-editor"
        aria-label="Image editor canvas with selectable highlighted regions"
        style={style}
      />
    );
  },
);

export default CanvasEditor;
