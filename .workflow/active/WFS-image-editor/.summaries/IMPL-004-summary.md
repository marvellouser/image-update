# Task: IMPL-004 F-002 claude-analyze-api

## Implementation Summary

Implemented the backend AI ingress: a thin, mockable wrapper around the local
`claude` CLI plus a Node-runtime Route Handler. Reproduces the empirically
verified CLI contract exactly (guidance spec §4) and validates the parsed
output against the §5 Analysis schema.

### Files Modified
- `lib/claude.ts` (created): spawns the `claude` CLI, parses the stdout wrapper
  `-> .result -> JSON.parse -> validate`, enforces a 60s timeout, and always
  cleans up the temp file/dir in a `finally` block. Spawn is injectable for tests.
- `app/api/analyze/route.ts` (created): `POST /api/analyze` Node-runtime handler
  bridging a multipart upload to `analyzeImage`. Maps timeouts to 504 and other
  CLI/parse failures to 502.
- `lib/claude.test.ts` (created): 17 vitest unit tests with a mocked
  child_process — no real CLI invoked.

### Content Added (`lib/claude.ts`)
- **`analyzeImage(image: Buffer, ext = ".png", options?): Promise<Analysis>`** —
  writes `image` to `os.tmpdir()/image-analyze-XXXX/<rand><ext>` (absolute path),
  spawns `claude` with `['-p', prompt, '--output-format','json','--allowedTools','Read']`,
  collects stdout, resolves a validated `Analysis` on clean exit, rejects on
  non-zero exit / spawn error / parse failure, and `AnalyzeTimeoutError` on 60s
  timeout (kills child). Temp dir removed in `finally`.
  `options` = `{ spawnFn?: SpawnFn; timeoutMs?: number }` for DI in tests.
- **`AnalyzeTimeoutError`** (class extends Error) — distinct type so the handler
  maps it to HTTP 504.
- **`buildPrompt(absImagePath): string`** — prompt instructing claude to Read the
  absolute path and return ONLY a JSON object with the exact §5 field names.
- **`stripCodeFences(text): string`** — defensively removes ```json / ``` fences.
- **`validateAnalysis(value): Analysis`** — asserts `width`/`height` finite numbers,
  `texts`/`regions` arrays, `summary` string; throws descriptive errors.
- **`parseCliOutput(stdout): Analysis`** — `JSON.parse(wrapper)` -> `.result`
  (string) -> stripCodeFences -> `JSON.parse(inner)` -> validate.
- **`ANALYZE_TIMEOUT_MS = 60_000`** (const), **`SpawnFn`** / **`SpawnedChild`** /
  **`AnalyzeOptions`** (types).

### Content Added (`app/api/analyze/route.ts`)
- **`export const runtime = "nodejs"`** — required for child_process/fs/os.
- **`POST(request: Request): Promise<NextResponse>`** — parses `formData().get("image")`
  as `File`, converts to `Buffer`, infers extension from MIME, calls `analyzeImage`,
  returns `NextResponse.json(analysis, 200)`.

## API Request/Response Contract (for IMPL-005)

### Endpoint
`POST /api/analyze`

### Request
- Content-Type: `multipart/form-data`
- Field `image`: the image `File` (png/jpeg/webp/gif). MIME type used only to pick
  a temp-file extension.

### Responses
- **200** — body is a schema-valid `Analysis` (see `lib/types.ts`):
  ```ts
  interface Analysis {
    width: number;
    height: number;
    texts: TextBlock[];   // { content, bbox{x,y,w,h}, approx_font_px, color_hex, align, description? }
    regions: Region[];    // { bbox{x,y,w,h}, description }
    summary: string;
  }
  ```
- **400** `{ error }` — not multipart / missing `image` field / empty file.
- **502** `{ error }` — CLI spawn failure, non-zero exit, or output parse/validation failure.
- **504** `{ error: "analysis timed out" }` — CLI exceeded the 60s timeout.

### Frontend usage example (IMPL-005)
```ts
const fd = new FormData();
fd.append("image", file); // File from the upload component
const res = await fetch("/api/analyze", { method: "POST", body: fd });
if (!res.ok) {
  const { error } = await res.json();
  // show error toast; res.status === 504 => timeout, 502 => CLI failure
  throw new Error(error);
}
const analysis: Analysis = await res.json(); // directly assignable, no remapping
```
Latency is ~15s per image (CLI inherent) — show a loading state; the backend hard-caps at 60s.
The frontend MUST NOT call claude directly — this handler is the only AI ingress (HARD constraint #1).

## Verification
- `pnpm exec vitest run lib/claude.test.ts` → 17 passed (no real CLI invoked).
- `pnpm exec vitest run` (full suite) → 34 passed (4 files).
- `pnpm exec tsc --noEmit` → exit 0 (strict TS clean).
- Convergence greps: POST export count == 1; argv contains `-p`/`--output-format`/`json`/`--allowedTools`/`Read`; tmpdir+unlink/rm refs >= 2.

## Status: ✅ Complete
