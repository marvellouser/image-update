# Task: IMPL-003 F-001 image-upload (drag/drop or pick single image + preview)

## Implementation Summary

Built the single-image upload entry point: a client-only React component that
accepts exactly one image via drag-and-drop or a hidden file picker, validates
MIME (`image/*`) and size, shows an in-memory object-URL preview, and emits the
selection upward via `onSelect`. Object URLs created by the component are revoked
on replace and on unmount to avoid `blob:` leaks. Wired into `app/page.tsx`, which
is now a `'use client'` editor shell holding the current selection in lifted
`useState` (single source of truth for downstream analyze/canvas/export tasks).
Strict TS clean, ASCII-only.

### Files Modified
- `components/ImageUpload.tsx` (created): client component; dropzone (role=button,
  keyboard-activatable) + hidden `<input type=file accept=image/*>`; single-file
  enforcement (takes `files[0]`); rejects non-images and oversize files with a
  visible `role="alert"` message; object-URL preview `<img>`; revokes prior URL on
  replace and on unmount; decodes natural dims via `Image` and passes them to `onSelect`.
- `components/ImageUpload.test.tsx` (created): 4 RTL tests — renders dropzone+input;
  valid PNG pick fires `onSelect(file, url, dims)` + shows preview; non-image
  (`text/plain`) shows error and does NOT fire `onSelect`; multi-drop keeps first
  file only. Stubs `URL.createObjectURL`/`revokeObjectURL` and a synchronous
  `Image` decoder for jsdom.
- `app/page.tsx` (modified): now `'use client'`; mounts `<ImageUpload>`, stores
  `{file, objectUrl, dims}` in `useState<SelectedImage | null>` (lifted state),
  shows a "Selected: name (WxH)" line when an image is chosen.

### Content Added
- **`ImageUpload`** default export (`components/ImageUpload.tsx`): the F-001 component.
- **`ImageUploadProps`** interface (`components/ImageUpload.tsx`):
  `{ onSelect: (file: File, objectUrl: string, dims: ImageDims) => void; maxBytes?: number }`.
  `maxBytes` defaults to 20 MB.
- **`ImageDims`** interface (`components/ImageUpload.tsx`): `{ width: number; height: number }`
  (decoded natural pixel size; `{0,0}` fallback if decode fails, e.g. jsdom).

## Outputs for Dependent Tasks

### Available Components
```typescript
import ImageUpload, { type ImageUploadProps, type ImageDims } from "@/components/ImageUpload";
```

### Prop Contract (authoritative for downstream wiring)
```typescript
interface ImageDims { width: number; height: number }

interface ImageUploadProps {
  // Fires once per valid selection. The File is the raw upload (send to the
  // analyze API in IMPL-004); objectUrl is a blob: URL for canvas/preview; dims
  // are the decoded natural pixel size for canvas sizing (IMPL-005).
  onSelect: (file: File, objectUrl: string, dims: ImageDims) => void;
  maxBytes?: number; // default 20 * 1024 * 1024
}
```
Note: criteria specify `onSelect(file, objectUrl)`; the implemented signature
adds a third `dims` argument (superset) so IMPL-005 canvas sizing has dimensions
without re-decoding. Object-URL lifecycle for URLs created here is owned by the
component (revoked on replace/unmount); the parent should not revoke them.

### Integration Points
- **IMPL-004 (F-002 analyze API)**: POST the `File` from `onSelect` to
  `app/api/analyze/route.ts`; backend writes it to `os.tmpdir()` and calls claude CLI.
- **IMPL-005 (F-003 overlay)**: use `objectUrl` as the canvas base image source and
  `dims` (`{width,height}`) for canvas intrinsic sizing / coordinate space.
- **State location**: current selection lives in `app/page.tsx`
  `useState<{file, objectUrl, dims} | null>` — extend this object with `analysis`
  and edit-overrides in later tasks rather than introducing a separate store.

### Usage Example
```tsx
"use client";
import ImageUpload from "@/components/ImageUpload";
// ...
<ImageUpload onSelect={(file, url, dims) => setImage({ file, url, dims })} />
```

## Verification Result
- `pnpm test -- --run components/ImageUpload.test.tsx` (via `vitest run`) -> 4 tests passed, exit 0 (>=2 required). ✅
- Full suite `vitest run` -> 3 files, 17 tests passed, exit 0 (no regression; app/page.test.tsx still green). ✅
- `pnpm tsc --noEmit` -> exit 0 (strict, no errors). ✅
- `test -f components/ImageUpload.tsx` -> present. ✅

## Status: ✅ Complete
