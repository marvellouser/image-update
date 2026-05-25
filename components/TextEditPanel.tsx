"use client";

import { useCallback, type ChangeEvent } from "react";
import type { TextBlock, TextEdit } from "@/lib/types";

/**
 * Pixel step for a single position-nudge button press. Small, so users can
 * fine-tune placement after the analysis-derived defaults.
 */
const NUDGE_STEP = 1;

/**
 * Resolve the effective (default-or-overridden) value for one editable field.
 * The analysis `TextBlock` provides the defaults; the in-flight `TextEdit`
 * (if any) provides user overrides. Position defaults come from the bbox.
 */
function effective(block: TextBlock, edit: TextEdit | null) {
  return {
    content: edit?.content ?? block.content,
    fontPx: edit?.fontPx ?? block.approx_font_px,
    colorHex: edit?.colorHex ?? block.color_hex,
    x: edit?.x ?? block.bbox.x,
    y: edit?.y ?? block.bbox.y,
  };
}

export interface TextEditPanelProps {
  /** Index of the target text block in `Analysis.texts` (becomes `TextEdit.id`). */
  index: number;
  /** The analysis-detected text block being edited (source of the defaults). */
  block: TextBlock;
  /**
   * The current override for this block, or `null` if none yet. The panel is a
   * pure controlled view: all state lives in the page (single source-of-truth).
   */
  edit: TextEdit | null;
  /**
   * Emitted on every control change with the full, merged `TextEdit` override
   * (id + all editable fields). The page merges it into its `Map<number, TextEdit>`.
   */
  onChange: (edit: TextEdit) => void;
}

/**
 * F-004 text-edit controls. When a text block is selected, this panel shows
 * editable fields seeded from the analysis (`content` / `approx_font_px` /
 * `color_hex` / bbox position) and emits a `TextEdit` override on every change.
 *
 * Pure UI: it owns no state. The page holds the edits Map and feeds the current
 * `edit` back in; `CanvasEditor.redraw` applies the override non-destructively
 * (cover old glyphs via edge-sampled fill, then draw new text). All editing is
 * client-side — no network (HARD constraint #3).
 */
export default function TextEditPanel({
  index,
  block,
  edit,
  onChange,
}: TextEditPanelProps) {
  const value = effective(block, edit);

  // Always emit a complete TextEdit so the page can store the merged override
  // verbatim without re-deriving defaults.
  const emit = useCallback(
    (patch: Partial<Omit<TextEdit, "id">>) => {
      onChange({
        id: String(index),
        content: value.content,
        fontPx: value.fontPx,
        colorHex: value.colorHex,
        x: value.x,
        y: value.y,
        ...patch,
      });
    },
    [index, onChange, value.content, value.fontPx, value.colorHex, value.x, value.y],
  );

  const onContent = useCallback(
    (e: ChangeEvent<HTMLTextAreaElement>) => emit({ content: e.target.value }),
    [emit],
  );

  const onFontPx = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const n = Number(e.target.value);
      if (Number.isFinite(n)) emit({ fontPx: n });
    },
    [emit],
  );

  const onColor = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => emit({ colorHex: e.target.value }),
    [emit],
  );

  const nudgeX = useCallback(
    (delta: number) => emit({ x: value.x + delta }),
    [emit, value.x],
  );

  const nudgeY = useCallback(
    (delta: number) => emit({ y: value.y + delta }),
    [emit, value.y],
  );

  return (
    <section aria-label="Edit text block" data-testid="text-edit-panel">
      <h2>Edit text</h2>

      <label>
        Content
        <textarea
          aria-label="Text content"
          value={value.content}
          onChange={onContent}
          rows={2}
        />
      </label>

      <label>
        Font size (px)
        <input
          type="number"
          aria-label="Font size in pixels"
          min={1}
          value={value.fontPx}
          onChange={onFontPx}
        />
      </label>

      <label>
        Color
        <input
          type="color"
          aria-label="Text color"
          value={value.colorHex}
          onChange={onColor}
        />
      </label>

      <fieldset>
        <legend>Position</legend>
        <span aria-label="X position">x: {value.x}</span>
        <button
          type="button"
          aria-label="Nudge left"
          onClick={() => nudgeX(-NUDGE_STEP)}
        >
          x-
        </button>
        <button
          type="button"
          aria-label="Nudge right"
          onClick={() => nudgeX(NUDGE_STEP)}
        >
          x+
        </button>
        <span aria-label="Y position">y: {value.y}</span>
        <button
          type="button"
          aria-label="Nudge up"
          onClick={() => nudgeY(-NUDGE_STEP)}
        >
          y-
        </button>
        <button
          type="button"
          aria-label="Nudge down"
          onClick={() => nudgeY(NUDGE_STEP)}
        >
          y+
        </button>
      </fieldset>
    </section>
  );
}
