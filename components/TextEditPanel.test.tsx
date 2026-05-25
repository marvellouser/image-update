import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { TextBlock, TextEdit } from "@/lib/types";
import TextEditPanel from "./TextEditPanel";

// Fixture text block matching guidance §5 (drives the seeded defaults).
const BLOCK: TextBlock = {
  content: "Hello",
  bbox: { x: 50, y: 60, w: 200, h: 40 },
  approx_font_px: 24,
  color_hex: "#ff0000",
  align: "left",
};

const INDEX = 1;

function setup(edit: TextEdit | null = null) {
  const onChange = vi.fn<(e: TextEdit) => void>();
  render(
    <TextEditPanel index={INDEX} block={BLOCK} edit={edit} onChange={onChange} />,
  );
  return { onChange };
}

describe("TextEditPanel", () => {
  it("seeds the controls from the selected TextBlock defaults", () => {
    setup();

    expect(screen.getByLabelText<HTMLTextAreaElement>("Text content").value).toBe(
      BLOCK.content,
    );
    expect(
      screen.getByLabelText<HTMLInputElement>("Font size in pixels").value,
    ).toBe(String(BLOCK.approx_font_px));
    expect(screen.getByLabelText<HTMLInputElement>("Text color").value).toBe(
      BLOCK.color_hex,
    );
    expect(screen.getByLabelText("X position").textContent).toContain(
      String(BLOCK.bbox.x),
    );
    expect(screen.getByLabelText("Y position").textContent).toContain(
      String(BLOCK.bbox.y),
    );
  });

  it("emits a full TextEdit (id from index) when the content changes", () => {
    const { onChange } = setup();

    fireEvent.change(screen.getByLabelText("Text content"), {
      target: { value: "Goodbye" },
    });

    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith({
      id: String(INDEX),
      content: "Goodbye",
      fontPx: BLOCK.approx_font_px,
      colorHex: BLOCK.color_hex,
      x: BLOCK.bbox.x,
      y: BLOCK.bbox.y,
    });
  });

  it("emits onChange when the font size changes", () => {
    const { onChange } = setup();

    fireEvent.change(screen.getByLabelText("Font size in pixels"), {
      target: { value: "40" },
    });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ id: String(INDEX), fontPx: 40 }),
    );
  });

  it("emits onChange when the color changes", () => {
    const { onChange } = setup();

    fireEvent.change(screen.getByLabelText("Text color"), {
      target: { value: "#00ff00" },
    });

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ id: String(INDEX), colorHex: "#00ff00" }),
    );
  });

  it("nudges position and emits the updated x/y", () => {
    const { onChange } = setup();

    fireEvent.click(screen.getByLabelText("Nudge right"));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ x: BLOCK.bbox.x + 1 }),
    );

    fireEvent.click(screen.getByLabelText("Nudge up"));
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ y: BLOCK.bbox.y - 1 }),
    );
  });

  it("prefers existing edit overrides over the block defaults", () => {
    setup({ id: String(INDEX), content: "Overridden", fontPx: 99 });

    expect(screen.getByLabelText<HTMLTextAreaElement>("Text content").value).toBe(
      "Overridden",
    );
    expect(
      screen.getByLabelText<HTMLInputElement>("Font size in pixels").value,
    ).toBe("99");
    // Unset fields fall back to the block defaults.
    expect(screen.getByLabelText<HTMLInputElement>("Text color").value).toBe(
      BLOCK.color_hex,
    );
  });
});
