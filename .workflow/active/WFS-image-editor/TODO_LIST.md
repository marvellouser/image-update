# Tasks: 本地图片编辑器 (WFS-image-editor)

MVP closed loop = IMPL-001 → IMPL-002 → IMPL-003 → IMPL-004 → IMPL-005 → IMPL-006 → IMPL-007.
Post-MVP enhancements = IMPL-008.

## Foundation
- [x] **IMPL-001**: Scaffold Next.js App Router + TypeScript project with vitest → [📋](./.task/IMPL-001.json) | [✅](./.summaries/IMPL-001-summary.md)
- [x] **IMPL-002**: Define Analysis types and Canvas geometry/drawing utilities → [📋](./.task/IMPL-002.json) | [✅](./.summaries/IMPL-002-summary.md)

## MVP Closed Loop (upload → analyze → edit text → export)
- [x] **IMPL-003**: F-001 image-upload (drag/drop or pick single image + preview) → [📋](./.task/IMPL-003.json) | [✅](./.summaries/IMPL-003-summary.md)
- [x] **IMPL-004**: F-002 claude-analyze-api (Route Handler spawns claude CLI, parses Analysis JSON) → [📋](./.task/IMPL-004.json) | [✅](./.summaries/IMPL-004-summary.md)
- [x] **IMPL-005**: F-003 analysis-overlay (Canvas renders image + selectable highlight boxes) → [📋](./.task/IMPL-005.json) | [✅](./.summaries/IMPL-005-summary.md)
- [x] **IMPL-006**: F-004 text-edit (edit selected text block, cover old + redraw new) → [📋](./.task/IMPL-006.json) | [✅](./.summaries/IMPL-006-summary.md)
- [x] **IMPL-007**: F-006 export (Canvas → PNG download, completes MVP) → [📋](./.task/IMPL-007.json) | [✅](./.summaries/IMPL-007-summary.md)

  **MVP loop CLOSED**: upload → analyze → edit text → export PNG.

## Post-MVP Enhancements
- [x] **IMPL-008**: F-005 region-replace + F-007 analysis-panel → [📋](./.task/IMPL-008.json) | [✅](./.summaries/IMPL-008-summary.md)

## Status Legend
- `- [ ]` = Pending task
- `- [x]` = Completed task
