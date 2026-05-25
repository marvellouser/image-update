# 本地图片编辑器 (image-update) — Confirmed Guidance Specification

**Metadata**: type=greenfield | platform=pnpm+Next.js | use=local-personal | ai=claude-cli (subscription, no API key) | date=2026-05-25

## 1. Project Positioning & Goals

**CONFIRMED Objective**: 一个纯本地、个人自用的 Web 应用——上传一张图片 → 调用本地 Claude CLI 做多模态分析 → 在浏览器 Canvas 上程序化编辑（改文案、替换区域）→ 导出。

**CONFIRMED Priority (MVP)**: 先跑通**最小闭环**——`上传 → 分析 → 改一段文字 → 导出`。精度打磨与编辑体验为后续迭代。

**CONFIRMED Success Criteria**:
- 上传一张含文字的图片，应用 MUST 在合理时间（~15s）内返回结构化分析结果并叠加可视化高亮。
- 用户 MUST 能选中一段被识别的文字，修改其内容，Canvas 实时重绘后导出 PNG。
- 全流程 MUST 纯本地运行，MUST NOT 依赖 API key 或任何云服务。

## 2. Concepts & Terminology

| Term | Definition | Category |
|------|------------|----------|
| 分析 (Analysis) | Claude CLI 对图片的多模态识别结果，含文字/坐标/样式/可替换区域 | core |
| 文字块 (TextBlock) | 图中一段文字，含 content + bbox + font + color + align | core |
| 可替换区域 (Region) | 图中可被新图替换的矩形区域，含 bbox + 描述 | core |
| bbox | 像素坐标矩形 {x, y, w, h}，原点左上角 | technical |
| Canvas 编辑 | 浏览器端 `<canvas>` 程序化合成：盖旧字/重绘新字/合成新图 | core |
| 工程 (Project) | 一张图 + 其分析结果 + 编辑操作的会话状态（仅内存/本地） | core |

## 3. Non-Goals (Out of Scope) — CONFIRMED

- **用户账号/登录**: 纯本地自用，无账号体系。
- **云端存储/多设备同步**: 图片与工程只存本地。
- **AI 生成式重画 (inpainting)**: MUST NOT 接入 SD/ComfyUI 等生图模型，只做 Canvas 程序化编辑。
- **多图批量处理**: 一次只处理一张图。

## 4. AI Integration — CLI 调用（已实测验证 ✅）

**VERIFIED Invocation** (实测于 claude CLI v2.1.150):
```
claude -p "<prompt 含图片绝对路径 + JSON schema 说明>" \
  --output-format json \
  --allowedTools "Read"
```
- 后端 (Next API route) MUST 将上传图片写入临时文件，提示词中以**绝对路径**引用，Claude 用 Read 工具读图。
- 返回为外层包裹 `{type:"result", result:"<内层JSON字符串>", ...}`；后端 MUST 解析 `stdout` → 取 `.result` → 再 `JSON.parse` 得到分析对象。
- 子进程 SHOULD 设超时（建议 60s）与错误兜底；分析中 MUST 给前端 loading 态。
- MAY 使用 `--model sonnet` 降低延迟/成本（订阅无边际成本，默认沿用即可）。
- MAY 用 `--json-schema` 强制结构化输出（当前 prompt-based 已稳定，作为增强项）。

**VERIFIED Accuracy** (实测): 字号估计准确，h1 颜色精确命中，bbox 与对齐可用，中英文混排文字识别全对。精度对 MVP 充分。

## 5. Analysis JSON Schema (CONFIRMED)

```json
{
  "width": 600,
  "height": 300,
  "texts": [
    {
      "content": "夏季大促 SALE",
      "bbox": { "x": 40, "y": 42, "w": 330, "h": 52 },
      "approx_font_px": 48,
      "color_hex": "#C0392B",
      "align": "left",
      "description": "主标题"
    }
  ],
  "regions": [
    {
      "bbox": { "x": 0, "y": 0, "w": 0, "h": 0 },
      "description": "可替换的图片区域，如产品图/logo"
    }
  ],
  "summary": "对整张图内容的一句话描述"
}
```
- `texts[]` 驱动"改文案"：盖旧字（取附近背景色或纯色矩形）+ 用 `approx_font_px`/`color_hex`/`align` 重绘新字。
- `regions[]` 驱动"替换区域"：用户上传新图，等比缩放合成进 bbox。

## 6. Architecture & Tech Stack (CONFIRMED)

- **框架**: Next.js (App Router) + TypeScript，pnpm 管理。
- **后端**: Next Route Handler (`app/api/analyze/route.ts`) 用 `node:child_process` 调 claude CLI。
- **前端**: React + 一个 `<canvas>` 编辑器组件，原图为底图，分析结果叠加可点选高亮框。
- **状态**: 客户端内存（无持久层）；导出走 `canvas.toBlob()` 下载。
- **临时文件**: 上传图写入 `os.tmpdir()`，分析后清理。

## 7. Risks & Constraints

- **延迟 ~15s**: → loading UI + 可取消。
- **bbox/颜色非像素级精确**: → 编辑器允许用户微调位置/字号/颜色（覆盖 AI 估计值）。
- **盖旧字的背景还原**: MVP 用 bbox 区域边缘采样色填充矩形；复杂背景为已知限制，后续迭代。
- **CLI 不可用/超时**: → 明确错误提示，不阻塞应用。

## 8. Feature Decomposition

| Feature ID | Name | Description | Priority |
|------------|------|-------------|----------|
| F-001 | image-upload | 拖拽/选择上传单张图片，预览 | High |
| F-002 | claude-analyze-api | Next API route 调 claude CLI，解析返回结构化分析 JSON | High |
| F-003 | analysis-overlay | Canvas 渲染原图 + 叠加文字块/区域高亮，可点选 | High |
| F-004 | text-edit | 选中文字块改内容，盖旧字重绘新字（支持微调字号/颜色/位置） | High |
| F-005 | region-replace | 选中可替换区域，上传新图等比合成 | Medium |
| F-006 | export | Canvas 导出 PNG 下载 | High |
| F-007 | analysis-panel | 侧栏展示 summary + 文字块/区域列表，与 Canvas 联动选中 | Medium |

## Next Steps

→ workflow-plan 消费本规范，生成实现计划与任务分解。MVP 闭环 = F-001 + F-002 + F-003 + F-004 + F-006。
