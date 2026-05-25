# Task: IMPL-007 F-006 export (PNG download — CLOSES the MVP loop)

## Implementation Summary

Implemented fully client-side PNG export. The key requirement was a CLEAN
(box-free) export: the downloaded PNG must contain the base image + applied
text edits but NONE of the selection/highlight overlay strokes (which IMPL-005
draws LAST in `redraw()`). This is guaranteed by giving `CanvasEditor.redraw()`
an `includeOverlays` flag and adding an imperative `exportPng()` handle that
redraws with `includeOverlays=false`, captures the blob via
`canvas.toBlob(cb,'image/png')`, then restores the interactive overlay frame.
A small `lib/exportCanvas.ts` util turns the blob into a download via an
object-URL anchor and revokes the URL afterwards. No network is touched
(HARD constraint #3). This closes the MVP loop: upload → analyze → edit text →
export.

### Files Modified
- `lib/exportCanvas.ts` (created): `canvasToPngBlob(canvas)` (Promise<Blob> via
  `toBlob(...,'image/png')`, rejects on null blob), `downloadBlob(blob,name)`
  (createObjectURL → temp `<a download>` appended to body → click → remove →
  `revokeObjectURL` in a `finally`), `exportCanvasToPng(canvas,name?)`
  (compose), and `defaultExportFilename(now?)` → `edited-<YYYYMMDD-HHMMSS>.png`.
- `components/CanvasEditor.tsx` (modified):
  - `redraw(includeOverlays = true)` — overlay highlight/selection strokes are
    now gated behind `if (!includeOverlays) return;` placed AFTER the base draw
    and text-edit layer, so a clean frame = base image + edits only.
  - Changed the forwarded ref from `HTMLCanvasElement` to a new
    `CanvasEditorHandle` (`{ canvas; exportPng(): Promise<Blob> }`) via
    `useImperativeHandle`. `exportPng()` runs `redraw(false)` → `canvasToPngBlob`
    → `redraw(true)` in a `finally` (overlays always restored, even on error).
  - The two render effects still call `redraw()` (defaults to overlays on), so
    on-screen interaction is unchanged.
- `components/ExportButton.tsx` (created): `'use client'` button taking
  `{ canvasRef: RefObject<CanvasEditorHandle | null>; disabled? }`. On click it
  awaits `handle.exportPng()` (the box-free capture) then `downloadBlob(blob,
  defaultExportFilename())`. Shows "Exporting…" + disables while busy.
- `app/page.tsx` (modified): added `canvasRef = useRef<CanvasEditorHandle>(null)`,
  passed it to `CanvasEditor` (`ref`) and `ExportButton` (`canvasRef`), and
  rendered the `ExportButton` in a toolbar above the canvas, enabled once an
  `analysis` exists (`disabled={!analysis}`, only mounted in the
  `status === "success" && analysis` branch).
- `components/ExportButton.test.tsx` (created): 3 RTL tests (see Verification).
- `components/CanvasEditor.test.tsx` (modified): updated the ref-exposure
  assertion for the new handle (`ref.current?.canvas === canvas` and
  `exportPng` is a function); imported `CanvasEditorHandle`.

## Content Added

### `lib/exportCanvas.ts`
- **`canvasToPngBlob(canvas): Promise<Blob>`** — wraps `toBlob(cb,'image/png')`.
- **`downloadBlob(blob, filename): void`** — object-URL anchor download + revoke.
- **`exportCanvasToPng(canvas, filename?): Promise<Blob>`** — blob + download.
- **`defaultExportFilename(now?): string`** — `edited-<timestamp>.png`.

### `components/CanvasEditor.tsx` (new export)
- **`interface CanvasEditorHandle`** — `{ readonly canvas: HTMLCanvasElement | null;
  exportPng(): Promise<Blob> }`. Ref type for the editor.
- `redraw` signature changed to `redraw(includeOverlays = true)`.

### `components/ExportButton.tsx`
- **`interface ExportButtonProps`** — `{ canvasRef: RefObject<CanvasEditorHandle | null>;
  disabled?: boolean }`.
- **`default ExportButton`** — the F-006 export button.

## Outputs for Dependent Tasks (IMPL-008 enhancements)
```ts
import ExportButton from "@/components/ExportButton";
import CanvasEditor, { type CanvasEditorHandle } from "@/components/CanvasEditor";
import { exportCanvasToPng, downloadBlob, defaultExportFilename } from "@/lib/exportCanvas";

// Page holds: const canvasRef = useRef<CanvasEditorHandle | null>(null);
// <CanvasEditor ref={canvasRef} ... />  <ExportButton canvasRef={canvasRef} disabled={!analysis} />
// canvasRef.current?.exportPng() -> Promise<Blob> of a box-free PNG.
```
IMPL-008 region-replace edits draw between base and overlay strokes too, so they
will be included in the clean export automatically (export only excludes the
`includeOverlays` stroke layer).

## How the exported PNG is guaranteed box-free
1. `redraw()` draws in order: clear → base image → text-edit cover+redraw →
   (only if `includeOverlays`) highlight/selection `strokeRect` boxes.
2. `exportPng()` calls `redraw(false)`, which `return`s before the stroke block,
   so the canvas at capture holds base + edits and NO boxes.
3. `canvas.toBlob('image/png')` reads exactly those clean pixels.
4. `redraw(true)` runs in a `finally` to restore the interactive overlays.
The `ExportButton.test.tsx` "CLEAN frame" test snapshots the `strokeRect` count
inside the mocked `toBlob` callback and asserts the export path added zero new
overlay strokes (count at capture == pre-click count), while `clearRect` ran
(base re-composited). The interactive on-screen redraw still strokes all 3
fixture boxes, proving overlays exist for interaction but not in the export.

## Verification
- `pnpm exec vitest run components/ExportButton.test.tsx` → **3 passed**:
  (1) click → `toBlob('image/png')` + `createObjectURL(blob)` + `anchor.click` +
  `revokeObjectURL(url)`; (2) clean box-free frame (no overlay strokes at
  capture); (3) `exportPng()` resolves the captured blob from the handle.
- `pnpm exec vitest run` (full suite) → **51 passed (8 files)**, no regressions
  (was 48; +3 new). `app/page.test.tsx` still green with the new ref wiring.
- `pnpm exec tsc --noEmit` → exit 0 (strict TS clean).
- Convergence criteria met: PNG via `toBlob` + `<a download>` object-URL click;
  overlays excluded via `redraw(includeOverlays:false)`; URL revoked; required
  files exist (`components/ExportButton.tsx`, `lib/exportCanvas.ts`).

## MVP loop: CLOSED
upload (F-001) → analyze (F-002) → overlay/select (F-003) → edit text (F-004) →
export PNG (F-006). All MVP features land and the closed loop is functional.

## Status: ✅ Complete
