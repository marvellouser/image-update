# Planning Notes — WFS-image-editor

## User Intent
- **GOAL**: 本地自用的图片编辑 Web 应用——上传图片 → 本地 claude CLI 多模态分析 → 浏览器 Canvas 程序化编辑（改文案/替换区域）→ 导出 PNG。
- **KEY_CONSTRAINTS**:
  - 纯本地、个人自用；无 API key，AI 走本地 claude CLI 订阅授权。
  - 技术栈固定：pnpm + Next.js (App Router) + TypeScript。
  - 编辑只用 Canvas 程序化方式，不接入生图/inpainting 模型。
  - MVP 优先跑通最小闭环：上传 → 分析 → 改一段文字 → 导出。
- **NON_GOALS**: 用户账号/登录、云端存储/多设备同步、AI 生成式重画、多图批量。

## Context Findings (greenfield)
- **CRITICAL_FILES**: 无（空目录，全新项目）。
- **ARCHITECTURE**: Next.js App Router 单体；前端 React + Canvas 编辑器；后端 Route Handler 用 node:child_process 调 claude CLI。
- **CONFLICT_RISK**: none（无既有代码）。
- **COMPLEXITY**: Medium（单模块）。

## VERIFIED Technical Facts (实测排险)
- claude CLI v2.1.150 图片分析已实测通过：
  `claude -p "<prompt 含图片绝对路径 + JSON shape>" --output-format json --allowedTools "Read"`
- 返回外层 `{type:"result", result:"<内层JSON字符串>"}`；后端取 `.result` 再 `JSON.parse`。
- 实测精度：文字内容/字号准确，颜色接近，bbox 可用。延迟 ~15s/张。

## Consolidated Constraints (HARD)
1. 所有 AI 调用 MUST 经后端 Route Handler 走 claude CLI，前端 MUST NOT 直连任何 AI 服务。
2. 分析结果 MUST 符合 guidance §5 的 Analysis JSON Schema。
3. 编辑与导出 MUST 全在客户端 Canvas 完成，MUST NOT 依赖网络。
4. 临时图片文件 MUST 写入 os.tmpdir() 并在分析后清理。

## Source Spec
见 .brainstorming/guidance-specification.md（Feature Decomposition F-001~F-007，MVP=F-001+F-002+F-003+F-004+F-006）。

## N+1 Context
### Decisions
| Decision | Rationale | Revisit? |
|----------|-----------|----------|
| Manual scaffold (not interactive create-next-app) | Non-interactive agent execution + pin vitest over Next-default jest | No |
| Single selection source-of-truth in app/page.tsx | Canvas + AnalysisPanel are both views/controllers of one selection state | No |
| Edit/region overrides held as client-side Maps applied in CanvasEditor.redraw | Non-destructive, replayable, keeps base image intact | No |
| 8 tasks, strictly sequential (IMPL-001→008) | Medium/single-module; each task builds on prior file structure | No |
| prompt-based JSON shape (not --json-schema) | VERIFIED contract is prompt-based; --json-schema is an enhancement | Yes (if shape drift observed) |

### Deferred (N+1 / post-this-plan)
- [ ] --model sonnet flag for lower latency (guidance §4 MAY) — defaults fine for subscription
- [ ] --json-schema strict structured output enforcement — enhancement if .result drift appears
- [ ] Complex-background cover fill beyond edge-sampling — known MVP limitation (§7)
- [ ] Persistence / project save-load — explicit Non-Goal, out of scope
