# Implementation Plan — 本地图片编辑器 (image-update)

**Session**: WFS-image-editor
**Generated**: 2026-05-25 by action-planning-agent
**Type**: Greenfield feature · Single module · Complexity = Medium
**Source spec**: `.brainstorming/guidance-specification.md`

---

## 1. Overview

A purely local, personal-use web app: upload one image → analyze it with the **local `claude` CLI** (multimodal) → programmatically edit it on an **HTML Canvas** (rewrite text, replace regions) → export PNG. No accounts, no cloud, no API key, no generative inpainting.

**MVP closed loop** (the early, dependency-ordered tasks): scaffold → F-001 upload → F-002 analyze API → F-003 overlay → F-004 text-edit → F-006 export. F-005 (region-replace) and F-007 (analysis-panel) follow.

## 2. Goals & Success Criteria

- Upload a text-bearing image and get a structured analysis + visual highlight overlay within ~15s.
- Select a detected text block, change its content (and tune size/color/position), see the Canvas redraw, and export a PNG.
- Entire flow runs locally with no API key and no cloud dependency.

## 3. Architecture & Tech Stack (HARD CONSTRAINTS)

- **Framework**: Next.js (App Router) + TypeScript, managed by **pnpm**.
- **Backend**: Next Route Handler (`app/api/analyze/route.ts`, `runtime='nodejs'`) using `node:child_process` to spawn the `claude` CLI.
- **Frontend**: React + a single `<canvas>` editor; original image is the base layer with selectable highlight overlays.
- **State**: client memory only (no persistence); export via `canvas.toBlob()`.
- **Temp files**: uploaded image written to `os.tmpdir()` (absolute path) and cleaned up after analysis.
- **Tests**: vitest + @testing-library/react (jsdom).

**VERIFIED claude CLI contract** (claude CLI v2.1.150, empirically tested):
```
claude -p "<prompt with image ABSOLUTE path + the §5 JSON shape>" --output-format json --allowedTools "Read"
```
- stdout is a wrapper `{type:"result", result:"<inner JSON string>", ...}`. Backend reads stdout → takes `.result` → `JSON.parse` it.
- Subscription auth (no API key). Latency ~15s/image → 60s timeout + graceful fallback.

**Consolidated hard constraints** (from planning-notes.md, applied to every task):
1. All AI calls MUST go through the backend Route Handler; the frontend MUST NOT call any AI service directly.
2. Analysis results MUST conform to the guidance §5 Analysis JSON Schema.
3. Editing and export MUST be fully client-side Canvas with no network dependency.
4. Temp image files MUST be written to `os.tmpdir()` and cleaned up after analysis.

## 4. Analysis JSON Schema (guidance §5)

```json
{ "width": 600, "height": 300,
  "texts": [{ "content": "...", "bbox": {"x":0,"y":0,"w":0,"h":0}, "approx_font_px": 48, "color_hex": "#C0392B", "align": "left", "description": "..." }],
  "regions": [{ "bbox": {"x":0,"y":0,"w":0,"h":0}, "description": "..." }],
  "summary": "..." }
```

## 5. Directory Structure (target)

```
image-update/
├─ app/
│  ├─ layout.tsx, page.tsx, globals.css
│  └─ api/analyze/route.ts        # F-002 backend
├─ components/                    # ImageUpload, CanvasEditor, TextEditPanel, ExportButton, AnalysisPanel, RegionReplacePanel
├─ lib/                           # types.ts, canvas.ts, claude.ts, useAnalyze.ts, exportCanvas.ts
├─ package.json, tsconfig.json, next.config.ts, vitest.config.ts, vitest.setup.ts
```

## 6. Task Breakdown (8 tasks, sequential)

| ID | Title | Feature | Depends on | Module |
|----|-------|---------|-----------|--------|
| IMPL-001 | Scaffold Next.js App Router + TS + vitest | infra | — | shared |
| IMPL-002 | Analysis types + Canvas geometry/drawing utils | shared | IMPL-001 | shared |
| IMPL-003 | image-upload (drag/drop + preview) | F-001 | IMPL-001 | frontend |
| IMPL-004 | claude-analyze-api (Route Handler + CLI) | F-002 | IMPL-002 | backend |
| IMPL-005 | analysis-overlay (Canvas + selectable boxes) | F-003 | IMPL-002,003,004 | frontend |
| IMPL-006 | text-edit (cover old + redraw new) | F-004 | IMPL-005 | frontend |
| IMPL-007 | export (Canvas → PNG) — **MVP complete** | F-006 | IMPL-006 | frontend |
| IMPL-008 | region-replace + analysis-panel | F-005, F-007 | IMPL-007 | frontend |

### Dependency / CLI execution graph
```
IMPL-001 (new)
 ├─ IMPL-002 (resume) ─ IMPL-004 (resume) ┐
 └─ IMPL-003 (fork) ───────────────────────┤
                                           IMPL-005 (merge_fork: 003+004)
                                            └─ IMPL-006 (resume)
                                                └─ IMPL-007 (resume)  ← MVP loop closed
                                                    └─ IMPL-008 (resume)
```

### Task summaries
- **IMPL-001** — Manually scaffold pnpm + Next.js App Router + strict TS, wire vitest/@testing-library/jsdom, create `app/ components/ lib/ app/api/`, base layout + smoke test. DoD: `pnpm build` and `pnpm test --run` green.
- **IMPL-002** — Define `Bbox/TextBlock/Region/Analysis` (mirrors §5) and pure Canvas utils `pointInBbox / sampleEdgeColor / drawImageToFit`, fully unit-tested. Foundation for parser, overlay, editor.
- **IMPL-003** — `ImageUpload` client component: drag/drop + file picker, single-image + MIME validation, object-URL preview, `onSelect` lifted to page.
- **IMPL-004** — `app/api/analyze/route.ts` + `lib/claude.ts`: write image to `os.tmpdir()` (absolute path), spawn `claude -p … --output-format json --allowedTools Read`, parse stdout `.result` → `JSON.parse` → validate §5, 60s timeout, cleanup in `finally`. Tests mock `child_process`.
- **IMPL-005** — `CanvasEditor` + `useAnalyze` hook: draw base image, POST to `/api/analyze` (loading/error/cancel), overlay N text + M region boxes, click hit-test via `pointInBbox` to select. Forward canvas ref for export.
- **IMPL-006** — `TextEditPanel` + CanvasEditor edit pipeline: cover old text via `sampleEdgeColor` fill, redraw new content with overridable font/color/align/position; non-destructive edit overrides, live redraw, zero network.
- **IMPL-007** — `ExportButton` + `exportCanvas`: clean render (no overlay boxes) → `canvas.toBlob('image/png')` → download anchor → revoke URL. **Closes MVP loop.**
- **IMPL-008** — `RegionReplacePanel` (F-005, composite a new image into a region via `drawImageToFit`) + `AnalysisPanel` (F-007, summary + texts/regions list with two-way linked selection). Client-only, additive.

## 7. Risks & Mitigations

| Risk | Likelihood | Impact | Mitigation |
|------|-----------|--------|-----------|
| claude CLI missing / not authed | Medium | High | Route Handler returns structured 502 with clear message; README documents prerequisite |
| Inner `.result` not valid JSON / shape drift | Medium | Medium | `validateAnalysis` explicit field checks; optional `--json-schema` enforcement |
| ~15s latency degrades UX | High | Low | Loading UI + cancel (AbortController); 60s hard timeout |
| Canvas display-vs-pixel coordinate mismatch | Medium | Medium | Keep canvas intrinsic size = analysis width/height; scale clicks by boundingRect ratio |
| Edge-sampled cover fill poor on complex bg | Medium | Medium | Documented MVP limitation; allow manual cover color override |

## 8. Quality Gates

- Every task has measurable `convergence.criteria` + an executable `convergence.verification` command.
- All tasks: `pnpm test -- --run <spec>` must pass; IMPL-001 also requires `pnpm build` exit 0.
- HARD constraints (1–4) enforced per task: AI only via backend, §5 schema, client-only editing/export, tmp cleanup.
- MVP acceptance: complete upload → analyze → edit text → export PNG (no highlight boxes) end-to-end after IMPL-007.

## CCW Workflow Phase

- [x] Brainstorming (guidance-specification.md, 3 roles)
- [x] Context gathering (context-package.json)
- [x] **Planning (this document + task JSONs + plan.json + TODO_LIST.md)** ← current
- [ ] Execution
- [ ] Review / verification
