/**
 * Pure, client-only Canvas geometry & pixel helpers.
 *
 * No React, no DOM globals, no network: callers pass in the
 * `CanvasRenderingContext2D` (or a compatible stub) so these functions stay
 * deterministic and unit-testable. The geometry math (`computeFitRect`) is
 * fully pure; the ctx-dependent helpers are thin wrappers over it.
 */

import type { Bbox } from "@/lib/types";

/** A 2D point in image-pixel coordinates. */
export interface Point {
  x: number;
  y: number;
}

/** Computed placement rectangle for fitting one rectangle inside another. */
export interface FitRect {
  /** Destination x (top-left), in target coordinates. */
  dx: number;
  /** Destination y (top-left), in target coordinates. */
  dy: number;
  /** Destination width. */
  dw: number;
  /** Destination height. */
  dh: number;
}

/**
 * Hit-test: is point `(px, py)` inside `bbox`?
 *
 * Inclusive on the top/left edges and inclusive on the bottom/right edges
 * (i.e. a point exactly on any border counts as inside).
 */
export function pointInBbox(px: number, py: number, bbox: Bbox): boolean {
  return (
    px >= bbox.x &&
    px <= bbox.x + bbox.w &&
    py >= bbox.y &&
    py <= bbox.y + bbox.h
  );
}

/**
 * Aspect-preserving fit: compute the largest rectangle of size
 * `srcW x srcH` (its aspect ratio preserved) that fits inside `bbox`,
 * centered within `bbox`.
 *
 * Pure & deterministic — the testable core of {@link drawImageToFit}.
 */
export function computeFitRect(srcW: number, srcH: number, bbox: Bbox): FitRect {
  // Degenerate source: nothing to draw, collapse to bbox top-left.
  if (srcW <= 0 || srcH <= 0) {
    return { dx: bbox.x, dy: bbox.y, dw: 0, dh: 0 };
  }

  const scale = Math.min(bbox.w / srcW, bbox.h / srcH);
  const dw = srcW * scale;
  const dh = srcH * scale;
  const dx = bbox.x + (bbox.w - dw) / 2;
  const dy = bbox.y + (bbox.h - dh) / 2;

  return { dx, dy, dw, dh };
}

/** Minimal subset of `CanvasRenderingContext2D` used for pixel sampling. */
export interface ImageDataSource {
  getImageData(sx: number, sy: number, sw: number, sh: number): ImageData;
}

/** Minimal subset of `CanvasRenderingContext2D` used for compositing. */
export interface DrawImageTarget {
  drawImage(
    image: CanvasImageSource,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
}

/** Clamp a number to the inclusive `[lo, hi]` range. */
function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

/** Convert a 0-255 channel value to a two-char lowercase hex string. */
function channelToHex(value: number): string {
  return clamp(Math.round(value), 0, 255).toString(16).padStart(2, "0");
}

/**
 * Sample the average color of the pixels along the perimeter (edges) of
 * `bbox` and return it as a `#RRGGBB` hex string. Used as the cover-fill
 * color when blanking old text (guidance §7 edge-sampling).
 *
 * Only opaque-weighted RGB is averaged: fully transparent pixels contribute
 * nothing. If no usable pixels are found, returns `#000000`.
 *
 * The bbox is clamped to the canvas extents reported by `getImageData`. The
 * `ctx` argument only needs a `getImageData` method, so a plain stub works in
 * tests.
 */
export function sampleEdgeColor(ctx: ImageDataSource, bbox: Bbox): string {
  // Normalize: clamp negative origin and ensure at least 1x1 region.
  const x = Math.max(0, Math.floor(bbox.x));
  const y = Math.max(0, Math.floor(bbox.y));
  const w = Math.max(1, Math.floor(bbox.w));
  const h = Math.max(1, Math.floor(bbox.h));

  const { data, width, height } = ctx.getImageData(x, y, w, h);

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;

  const accumulate = (col: number, row: number): void => {
    if (col < 0 || col >= width || row < 0 || row >= height) return;
    const idx = (row * width + col) * 4;
    const alpha = data[idx + 3] ?? 0;
    if (alpha === 0) return;
    rSum += data[idx] ?? 0;
    gSum += data[idx + 1] ?? 0;
    bSum += data[idx + 2] ?? 0;
    count += 1;
  };

  // Top and bottom rows.
  for (let col = 0; col < width; col += 1) {
    accumulate(col, 0);
    if (height > 1) accumulate(col, height - 1);
  }
  // Left and right columns (excluding corners already counted).
  for (let row = 1; row < height - 1; row += 1) {
    accumulate(0, row);
    if (width > 1) accumulate(width - 1, row);
  }

  if (count === 0) return "#000000";

  const r = channelToHex(rSum / count);
  const g = channelToHex(gSum / count);
  const b = channelToHex(bSum / count);
  return `#${r}${g}${b}`;
}

/**
 * Draw `img` into `bbox`, scaled to fit while preserving aspect ratio and
 * centered within the box. Returns the computed {@link FitRect} for callers
 * that need it (e.g. for selection bookkeeping).
 *
 * The geometry is delegated to the pure {@link computeFitRect}; only the
 * final `drawImage` touches the context.
 */
export function drawImageToFit(
  ctx: DrawImageTarget,
  img: CanvasImageSource,
  srcW: number,
  srcH: number,
  bbox: Bbox,
): FitRect {
  const rect = computeFitRect(srcW, srcH, bbox);
  if (rect.dw > 0 && rect.dh > 0) {
    ctx.drawImage(img, rect.dx, rect.dy, rect.dw, rect.dh);
  }
  return rect;
}
