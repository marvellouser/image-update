# Task: IMPL-005 F-003 analysis-overlay

## Implementation Summary

Completed the visual core of the editor: a client-only `CanvasEditor` that draws
the uploaded image as the bottom layer at the analysis pixel dimensions and
overlays clickable highlight boxes for every detected text block and region.
Wired `app/page.tsx` to trigger analysis on upload (loading / error+retry /
cancel UI) and to own a single selection source-of-truth. The pre-existing
`lib/useAnalyze.ts` (abortable hook) was reviewed against the contract and kept
as-is — it already matched.

### Files Modified
- `components/CanvasEditor.tsx` (created): `'use client'` `forwardRef<HTMLCanvasElement>`
  component. Decodes `imageUrl` into an `HTMLImageElement`, sizes the `<canvas>`
  intrinsic resolution to `analysis.{width,height}` (falls back to `dims`), and
  on every analysis/selection change runs `redraw()`: clear → drawImage base →
  strokeRect each text box (blue) then each region box (green); the selected box
  is re-stroked amber + thicker. Click handler maps client coords through the
  `getBoundingClientRect` ratio into image-pixel space and hit-tests with
  `pointInBbox` (texts take priority over regions). The underlying `<canvas>` is
  exposed via ref for IMPL-007 export.
- `app/page.tsx` (modified): now uses `useAnalyze()`, calls `analyze(file)` on
  upload, renders a loading `role="status"` block with a Cancel button, an
  `role="alert"` error block with a Retry button, and `CanvasEditor` on success.
  Holds `selected: Selection | null` as the single selection source-of-truth.
- `components/CanvasEditor.test.tsx` (created): 4 RTL tests with a spy 2D ctx and
  stubbed `getBoundingClientRect`.
- `lib/useAnalyze.test.ts` (created): 3 tests (success / error / cancel) with a
  mocked `fetch`.
- `lib/useAnalyze.ts` (verified, unchanged): contract-correct.

## Content Added

### `components/CanvasEditor.tsx`
- **`interface Selection`** — `{ kind: 'text' | 'region'; index: number }`. The
  selection model shared across the app (canvas + future AnalysisPanel).
- **`interface CanvasEditorProps`** — `{ imageUrl: string; dims: {width;height};
  analysis: Analysis | null; selected: Selection | null; onSelectionChange: (next: Selection | null) => void }`.
- **`default CanvasEditor`** — `forwardRef<HTMLCanvasElement, CanvasEditorProps>`.
- Stroke constants: `TEXT_STROKE` `#2563eb`, `REGION_STROKE` `#16a34a`,
  `SELECTED_STROKE` `#f59e0b`, `BASE_LINE_WIDTH` `2`, `SELECTED_LINE_WIDTH` `4`.

## Outputs for Dependent Tasks (IMPL-006 text-edit / IMPL-007 export)

### Available Components
```ts
import CanvasEditor, { type Selection } from "@/components/CanvasEditor";
import { useAnalyze } from "@/lib/useAnalyze";
```

### Selection State (single source-of-truth, owned by app/page.tsx)
- `selected: Selection | null` lives in `app/page.tsx` `useState`.
- `Selection = { kind: 'text' | 'region'; index }` where `index` is the position
  in `analysis.texts` (text) or `analysis.regions` (region).
- `CanvasEditor` is a controlled view: it reads `selected` and requests changes
  via `onSelectionChange(next)`; clicking empty canvas emits `null`.
- IMPL-006 should read the same `selected` value to know which `TextBlock` to
  edit (e.g. `analysis.texts[selected.index]` when `selected.kind === 'text'`).

### CanvasEditor redraw contract (for IMPL-006 overlays / IMPL-007 export)
- Intrinsic canvas size == `analysis.{width,height}` (1:1 with bbox pixel space).
  Hit-testing scales clicks by the boundingRect ratio, so CSS may shrink the
  element for display without breaking selection.
- `redraw()` order is: `clearRect` → `drawImage(base)` → text strokes → region
  strokes → (selected re-stroke). IMPL-006 should plug non-destructive
  `TextEdit` overlays into this same single `redraw()` between the base draw and
  the box strokes (planning-notes decision: edits held as client-side Maps,
  applied in redraw, base image untouched).
- The decoded base `HTMLImageElement` is cached in an internal ref; selection
  changes do not re-decode.
- Export (IMPL-007): obtain the live `<canvas>` via the forwarded `ref` and call
  `canvas.toDataURL('image/png')` / `toBlob`. The canvas already holds the
  composited base + (future) edits at full resolution.

### useAnalyze hook surface
```ts
const { analysis, status, loading, error, analyze, run, cancel } = useAnalyze();
// status: 'idle' | 'loading' | 'success' | 'error'; run === analyze; cancel() aborts.
```

## Verification
- `pnpm exec vitest run` (full suite) → **41 passed (6 files)**; new files:
  `components/CanvasEditor.test.tsx` (4) + `lib/useAnalyze.test.ts` (3).
- `pnpm exec tsc --noEmit` → exit 0 (strict TS clean).
- Convergence criteria met: base image bottom layer; N+M distinct boxes
  (strokeRect call count == texts+regions, asserted in test); click→pointInBbox→
  onSelectionChange with correct kind/index; empty click clears; 3 async states
  (loading spinner + cancel, error + retry) wired in page; useAnalyze posts
  FormData to /api/analyze and exposes abortable state.

## Status: ✅ Complete
