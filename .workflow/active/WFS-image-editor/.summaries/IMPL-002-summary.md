# Task: IMPL-002 Define Analysis types and Canvas geometry/drawing utilities

## Implementation Summary

Created the shared domain model mirroring guidance §5 Analysis JSON Schema, plus
pure/client-only Canvas geometry and pixel helpers, with full vitest coverage.
Types are field-exact so `JSON.parse(...)` of the CLI output is directly
assignable to `Analysis` with no remapping. Canvas utils have no React/DOM-global
coupling: callers pass a `CanvasRenderingContext2D` (or a compatible stub), and
the geometry math is extracted into a pure `computeFitRect` helper for testability.
Strict TS, no `any` leaks.

### Files Modified (all created)
- `lib/types.ts`: domain interfaces `Bbox`, `TextBlock`, `Region`, `Analysis`, the
  `TextAlign` union, and the client-side `TextEdit` override type.
- `lib/canvas.ts`: pure utils `pointInBbox`, `sampleEdgeColor`, `drawImageToFit`,
  the pure helper `computeFitRect`, and supporting `Point` / `FitRect` /
  `ImageDataSource` / `DrawImageTarget` interfaces.
- `lib/canvas.test.ts`: 12 vitest unit tests across all utils (hit-test boundaries,
  uniform/transparent/perimeter-only edge sampling, fit-rect scale/centering,
  drawImage invocation + degenerate no-draw).

> Note: task JSON `files[]`/`focus_paths` specify `lib/canvas.ts` + `lib/canvas.test.ts`
> (authoritative); these are used instead of the prompt's alternate `lib/canvas-utils.ts`.

## Outputs for Dependent Tasks

### Available Components
```typescript
import type {
  Bbox,        // { x: number; y: number; w: number; h: number }
  TextAlign,   // "left" | "center" | "right"
  TextBlock,   // { content; bbox; approx_font_px; color_hex; align; description? }
  Region,      // { bbox; description }
  Analysis,    // { width; height; texts: TextBlock[]; regions: Region[]; summary }
  TextEdit,    // { id; content?; fontPx?; colorHex?; x?; y? } (client override)
} from "@/lib/types";

import {
  pointInBbox,      // (px: number, py: number, bbox: Bbox) => boolean  (inclusive edges)
  sampleEdgeColor,  // (ctx: ImageDataSource, bbox: Bbox) => string  ("#rrggbb", "#000000" if none)
  drawImageToFit,   // (ctx: DrawImageTarget, img: CanvasImageSource, srcW, srcH, bbox: Bbox) => FitRect
  computeFitRect,   // (srcW: number, srcH: number, bbox: Bbox) => FitRect  (pure)
  type Point,             // { x: number; y: number }
  type FitRect,           // { dx: number; dy: number; dw: number; dh: number }
  type ImageDataSource,   // { getImageData(sx, sy, sw, sh): ImageData }
  type DrawImageTarget,   // { drawImage(image, dx, dy, dw, dh): void }
} from "@/lib/canvas";
```

### Integration Points
- **F-002 parser (IMPL-004)**: `JSON.parse` result is assignable to `Analysis`
  with no field remapping (names match §5 exactly).
- **F-003 overlay (IMPL-005)**: use `pointInBbox(mx, my, block.bbox)` for
  click selection / hit-testing of text & region boxes.
- **F-004 text-edit (IMPL-006)**: cover old glyphs with a rect filled by
  `sampleEdgeColor(ctx, block.bbox)` (edge-sampled background, §7), then redraw;
  hold per-block user overrides as `TextEdit` keyed by block id.
- **F-005 region-replace (IMPL-008)**: `drawImageToFit(ctx, img, img.naturalWidth,
  img.naturalHeight, region.bbox)` for aspect-preserving centered compositing;
  use `computeFitRect` alone when only the placement rect is needed.

### Usage Examples
```typescript
// Hit-test a click against a text block
const hit = analysis.texts.find((t) => pointInBbox(clickX, clickY, t.bbox));

// Cover-fill color for blanking old text
const fill = sampleEdgeColor(ctx, block.bbox); // e.g. "#c0392b"
ctx.fillStyle = fill;
ctx.fillRect(block.bbox.x, block.bbox.y, block.bbox.w, block.bbox.h);

// Composite a replacement image into a region, aspect-preserving + centered
const rect = drawImageToFit(ctx, newImg, newImg.naturalWidth, newImg.naturalHeight, region.bbox);
```

## Verification Result
- `grep -E 'export (interface|type) (Bbox|TextBlock|Region|Analysis)' lib/types.ts | wc -l` = 4 ✅
- `grep -E 'export function (pointInBbox|sampleEdgeColor|drawImageToFit)' lib/canvas.ts | wc -l` = 3 ✅
- `pnpm tsc --noEmit` → exit 0 (strict, no `any`) ✅
- `npx vitest run lib/canvas.test.ts` → 12 tests passed, exit 0 (>=3 required) ✅
- `npx vitest run` (full suite) → 2 files, 13 tests passed, exit 0 (no regression) ✅

## Status: ✅ Complete
