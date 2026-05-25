# Task: IMPL-006 F-004 text-edit

## Implementation Summary

Implemented client-only, non-destructive text editing. When a detected text
block is selected, a `TextEditPanel` (seeded from the analysis defaults) emits
`TextEdit` overrides; the page holds them in a `Map<number, TextEdit>` keyed by
the text block's index in `analysis.texts` and passes the Map to `CanvasEditor`.
On `redraw()`, each edited block has its original bbox covered with an
edge-sampled background fill (`sampleEdgeColor`) and then the new text redrawn
with the overridden font / color / align / position — layered over the intact
base image, before the highlight boxes. Zero network calls (HARD constraint #3).

### Files Modified
- `components/TextEditPanel.tsx` (created): `'use client'` pure controlled UI.
  Inputs — content `<textarea>`, font-size `<input type=number>`, color
  `<input type=color>`, and x/y nudge buttons (±1px). Seeded from
  `block.content` / `approx_font_px` / `color_hex` / `bbox.{x,y}` (or the
  existing override). Emits a complete `TextEdit` (`id = String(index)`) on every
  change via `onChange`.
- `components/CanvasEditor.tsx` (modified): added optional
  `edits?: Map<number, TextEdit>` prop; in `redraw()` (between base draw and box
  strokes) applies each edit — `fillStyle = sampleEdgeColor(ctx, bbox)` →
  `fillRect(bbox)` (cover) → set `ctx.font`/`fillStyle`/`textAlign` → `fillText`
  at `(x, textBaselineY(y, fontPx))`. Added `edits` to the `redraw` dep array.
  Exported pure helpers `resolveTextEdit(block, edit)` and
  `textBaselineY(topY, fontPx)` for testable edit-math.
- `app/page.tsx` (modified): added `edits` state (`Map<number, TextEdit>`),
  immutable `handleEditChange` (new Map per change so the redraw effect re-runs),
  resets `edits` on new upload and on retry, renders `TextEditPanel` beside the
  canvas only when `selected?.kind === 'text'`, and passes `edits` to
  `CanvasEditor`.
- `components/TextEditPanel.test.tsx` (created): 6 RTL tests.
- `components/CanvasEditor.test.tsx` (modified): spy ctx extended with
  `fillRect`/`fillText`/`getImageData`/`font`/`fillStyle`/`textAlign`; added a
  cover+redraw test asserting fillRect cover, fillText content/position, and
  draw order (fillRect < fillText < strokeRect).

## Content Added

### `components/TextEditPanel.tsx`
- **`interface TextEditPanelProps`** — `{ index: number; block: TextBlock; edit: TextEdit | null; onChange: (edit: TextEdit) => void }`.
- **`default TextEditPanel`** — pure controlled panel; owns no state.

### `components/CanvasEditor.tsx` (new exports)
- **`textBaselineY(topY, fontPx) => number`** — baseline = `topY + fontPx*0.8`.
- **`resolveTextEdit(block, edit) => ResolvedTextEdit`** — merges override onto
  block defaults (`content, fontPx, colorHex, align, x, y`).
- **`interface ResolvedTextEdit`** — `{ content; fontPx; colorHex; align: CanvasTextAlign; x; y }`.
- `CanvasEditorProps` gained optional **`edits?: Map<number, TextEdit>`**.

## Outputs for Dependent Tasks (IMPL-007 export)

### Edits state contract
```ts
// app/page.tsx owns:
const [edits, setEdits] = useState<Map<number, TextEdit>>(new Map());
// key = index into analysis.texts; value = full TextEdit (id = String(index)).
// Immutable updates (new Map each change) so CanvasEditor.redraw re-runs.
// Reset to new Map() on new upload and on retry.
```

### CanvasEditor redraw order (now final for MVP)
`clearRect` → `drawImage(base)` → **for each edit: `fillRect` cover (edge-sampled)
then `fillText` new text** → text strokes → region strokes → (selected re-stroke).
The edits layer is non-destructive: only the in-memory Map is read, the base
`HTMLImageElement` is never mutated, so edits are fully replayable.

### Export handoff (IMPL-007)
- The composited result (base + applied text edits) lives on the live `<canvas>`
  obtained via the existing forwarded `ref` on `CanvasEditor`.
- IMPL-007 should call `canvas.toDataURL('image/png')` / `toBlob` on that ref to
  download. Note: the redraw also strokes the highlight/selection boxes; if a
  clean export is required, IMPL-007 may want to redraw without overlays or
  temporarily clear `selected` before capturing (overlays are strokes drawn
  last; the base+edits are already on the canvas underneath them).

## Verification
- `pnpm exec vitest run components/TextEditPanel.test.tsx components/CanvasEditor.test.tsx`
  → **11 passed** (TextEditPanel 6, CanvasEditor 5).
- `pnpm exec vitest run` (full suite) → **48 passed (7 files)**, no regressions.
- `pnpm exec tsc --noEmit` → exit 0 (strict TS clean).
- Convergence criteria met: panel shows content/fontPx/color/x-y controls when a
  text block is selected; cover (`fillRect`) precedes redraw (`fillText`) which
  precedes the highlight strokes; new text uses overridden font/color/align/
  position; edits held as `Map<number, TextEdit>` and applied in redraw with zero
  fetch; changing any control updates the Map → new reference → live redraw.

## Status: ✅ Complete
