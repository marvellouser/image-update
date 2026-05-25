# Task: IMPL-008 F-005 region-replace + F-007 analysis-panel

## Implementation Summary

Completed a partially-implemented task (prior run interrupted by network error).
The two panel components and their page references already existed on disk and
were verified correct. The missing pieces — a CanvasEditor compositing bug, the
page wiring of region-image state, and all tests — were finished.

### Files Modified
- `components/CanvasEditor.tsx`: FIXED the F-005 gap. The `regionImages` prop was
  destructured but never used in `redraw()`. Added a region-composite block that,
  for each replaced region, calls `drawImageToFit(ctx, img, img.naturalWidth,
  img.naturalHeight, region.bbox)` — layered over the base image and text edits
  but BEFORE the overlay highlight boxes. This block runs regardless of
  `includeOverlays`, so the clean export path (`redraw(false)`) now contains
  region replacements while boxes remain excluded. Added `regionImages` to the
  `redraw` `useCallback` dependency array so new Map references re-render.
- `app/page.tsx`: Wired the panels and region state. Added `regionImages`
  `Map<number, HTMLImageElement>` state, `handleRegionReplace`/`handleRegionClear`
  callbacks (immutable Map updates), reset of `regionImages` on new upload and on
  retry, an `AnalysisPanel` sidebar bound to the shared `selected` state, the
  `regionImages` prop passed to `CanvasEditor`, and a conditional
  `RegionReplacePanel` shown only when `selected.kind === "region"`.
- `.workflow/active/WFS-image-editor/TODO_LIST.md`: Marked IMPL-008 done.

### Files Created
- `components/AnalysisPanel.test.tsx`: RTL suite (4 tests) — renders summary +
  N+M items from a fixture (2 texts + 2 regions = 4 buttons); clicking a text
  item fires `onSelect({kind:"text", index})`; clicking a region item fires
  `onSelect({kind:"region", index})`; an externally-driven `selected` prop marks
  the matching item active (`data-active="true"`, `aria-pressed="true"`),
  proving two-way linked selection.
- `components/RegionReplacePanel.test.tsx`: RTL + CanvasEditor suite (3 tests) —
  panel decodes the uploaded file (stubbed `URL.createObjectURL` + `Image`) and
  emits `onReplace(index, img)`; CanvasEditor composites the replacement via
  `drawImageToFit` at the `computeFitRect` rect BEFORE any box stroke; the clean
  export (`exportPng` → `redraw(false)`) re-composites the region with NO
  intervening box stroke, confirming a box-free region export.

### Components Verified (already on disk, confirmed correct, unchanged)
- `components/AnalysisPanel.tsx`: summary + text/region list, `onSelect`,
  active-item styling via `selected` prop.
- `components/RegionReplacePanel.tsx`: reuses `ImageUpload`, decodes object URL
  to `HTMLImageElement`, emits `onReplace`/`onClear`.

## Outputs for Dependent Tasks

### Integration Points
- `CanvasEditor` accepts `regionImages?: Map<number, HTMLImageElement>` and now
  honors it in both interactive and clean-export renders.
- `app/page.tsx` holds `regionImages` as the client-side override Map (mirrors
  the `edits` Map pattern); base image stays untouched and replacements are
  replayable.

### Usage
```tsx
<AnalysisPanel analysis={analysis} selected={selected} onSelect={setSelected} />
<CanvasEditor ... regionImages={regionImages} />
{selected?.kind === "region" && (
  <RegionReplacePanel index={selected.index} region={analysis.regions[selected.index]}
    hasReplacement={regionImages.has(selected.index)}
    onReplace={handleRegionReplace} onClear={handleRegionClear} />
)}
```

## Verification
- `pnpm exec vitest run` -> 10 files, 58 tests passing (51 prior + 7 new, no
  regressions). Used `vitest run` (not watch); no background process left running.
- `pnpm exec tsc --noEmit` -> exit 0, no type errors.
- Box-free region export CONFIRMED: clean redraw composites the region image at
  the `computeFitRect` rect with no box stroke in between.
- Client-only: no `fetch` calls added (HARD constraint #3 upheld).

## Status: Complete
