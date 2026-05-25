import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Analysis, TextEdit } from "@/lib/types";
import CanvasEditor, {
  type Selection,
  type CanvasEditorHandle,
} from "./CanvasEditor";

// Fixture analysis matching guidance §5: 2 text blocks + 1 region = 3 boxes.
const ANALYSIS: Analysis = {
  width: 800,
  height: 600,
  texts: [
    {
      content: "Title",
      bbox: { x: 10, y: 20, w: 100, h: 40 },
      approx_font_px: 32,
      color_hex: "#111111",
      align: "left",
    },
    {
      content: "Subtitle",
      bbox: { x: 10, y: 80, w: 120, h: 30 },
      approx_font_px: 18,
      color_hex: "#333333",
      align: "left",
    },
  ],
  regions: [{ bbox: { x: 400, y: 300, w: 150, h: 150 }, description: "photo" }],
  summary: "A test image.",
};

const TOTAL_BOXES = ANALYSIS.texts.length + ANALYSIS.regions.length; // 3

// A spy 2D context covering only the methods CanvasEditor calls.
function makeSpyCtx() {
  return {
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    strokeRect: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    // Edge sampling reads pixels; return a tiny uniform-blue 1x1 buffer so
    // sampleEdgeColor produces a deterministic, non-throwing result.
    getImageData: vi.fn(() => ({
      data: new Uint8ClampedArray([0, 0, 255, 255]),
      width: 1,
      height: 1,
    })),
    lineWidth: 0,
    strokeStyle: "",
    fillStyle: "",
    font: "",
    textAlign: "left" as CanvasTextAlign,
  };
}

let spyCtx: ReturnType<typeof makeSpyCtx>;

beforeEach(() => {
  spyCtx = makeSpyCtx();
  // Stub the 2D context for every canvas in the test.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => spyCtx as unknown as CanvasRenderingContext2D,
  );
  // jsdom returns an all-zero DOMRect; make the canvas occupy intrinsic space
  // so client->canvas coordinate mapping is 1:1 in tests.
  vi.spyOn(
    HTMLCanvasElement.prototype,
    "getBoundingClientRect",
  ).mockImplementation(
    () =>
      ({
        left: 0,
        top: 0,
        width: ANALYSIS.width,
        height: ANALYSIS.height,
        right: ANALYSIS.width,
        bottom: ANALYSIS.height,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("CanvasEditor", () => {
  it("renders a canvas sized to the analysis and strokes one box per text + region", () => {
    const ref = createRef<CanvasEditorHandle>();
    render(
      <CanvasEditor
        ref={ref}
        imageUrl="blob:mock"
        dims={{ width: ANALYSIS.width, height: ANALYSIS.height }}
        analysis={ANALYSIS}
        selected={null}
        onSelectionChange={vi.fn()}
      />,
    );

    const canvas = screen.getByTestId("canvas-editor") as HTMLCanvasElement;
    expect(canvas).toBeInTheDocument();
    expect(canvas.width).toBe(ANALYSIS.width);
    expect(canvas.height).toBe(ANALYSIS.height);
    // forwardRef exposes an imperative handle wrapping the canvas + exportPng.
    expect(ref.current?.canvas).toBe(canvas);
    expect(typeof ref.current?.exportPng).toBe("function");

    // N+M highlight boxes drawn (image decode is async/absent in jsdom, but the
    // overlay strokes are independent of the base image draw).
    expect(spyCtx.strokeRect).toHaveBeenCalledTimes(TOTAL_BOXES);
  });

  it("maps a click inside a text bbox to onSelectionChange({kind:'text', index})", () => {
    const onSelectionChange = vi.fn<(s: Selection | null) => void>();
    render(
      <CanvasEditor
        imageUrl="blob:mock"
        dims={{ width: ANALYSIS.width, height: ANALYSIS.height }}
        analysis={ANALYSIS}
        selected={null}
        onSelectionChange={onSelectionChange}
      />,
    );

    const canvas = screen.getByTestId("canvas-editor");
    // Center of texts[1]: x=10..130, y=80..110 -> (70, 95).
    fireEvent.click(canvas, { clientX: 70, clientY: 95 });

    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect(onSelectionChange).toHaveBeenCalledWith({ kind: "text", index: 1 });
  });

  it("maps a click inside a region bbox to onSelectionChange({kind:'region', index})", () => {
    const onSelectionChange = vi.fn<(s: Selection | null) => void>();
    render(
      <CanvasEditor
        imageUrl="blob:mock"
        dims={{ width: ANALYSIS.width, height: ANALYSIS.height }}
        analysis={ANALYSIS}
        selected={null}
        onSelectionChange={onSelectionChange}
      />,
    );

    const canvas = screen.getByTestId("canvas-editor");
    // Center of regions[0]: x=400..550, y=300..450 -> (475, 375).
    fireEvent.click(canvas, { clientX: 475, clientY: 375 });

    expect(onSelectionChange).toHaveBeenCalledWith({
      kind: "region",
      index: 0,
    });
  });

  it("clears the selection when clicking empty canvas area", () => {
    const onSelectionChange = vi.fn<(s: Selection | null) => void>();
    render(
      <CanvasEditor
        imageUrl="blob:mock"
        dims={{ width: ANALYSIS.width, height: ANALYSIS.height }}
        analysis={ANALYSIS}
        selected={{ kind: "text", index: 0 }}
        onSelectionChange={onSelectionChange}
      />,
    );

    const canvas = screen.getByTestId("canvas-editor");
    // A point inside no box.
    fireEvent.click(canvas, { clientX: 700, clientY: 10 });

    expect(onSelectionChange).toHaveBeenCalledWith(null);
  });

  it("covers the original bbox then redraws the new text for an edited block", () => {
    const edit: TextEdit = {
      id: "0",
      content: "New Title",
      fontPx: 48,
      colorHex: "#00ff00",
      x: 12,
      y: 22,
    };
    const edits = new Map<number, TextEdit>([[0, edit]]);

    render(
      <CanvasEditor
        imageUrl="blob:mock"
        dims={{ width: ANALYSIS.width, height: ANALYSIS.height }}
        analysis={ANALYSIS}
        selected={null}
        onSelectionChange={vi.fn()}
        edits={edits}
      />,
    );

    // Cover step: the original bbox of texts[0] is filled.
    const orig = ANALYSIS.texts[0].bbox;
    expect(spyCtx.fillRect).toHaveBeenCalledWith(orig.x, orig.y, orig.w, orig.h);

    // Redraw step: the new content is drawn at the overridden position.
    expect(spyCtx.fillText).toHaveBeenCalledTimes(1);
    const [content, x, y] = spyCtx.fillText.mock.calls[0];
    expect(content).toBe("New Title");
    expect(x).toBe(12);
    // baseline = topY + fontPx * 0.8 = 22 + 48*0.8 = 60.4
    expect(y).toBeCloseTo(22 + 48 * 0.8, 5);

    // Cover precedes the text draw (fillRect before fillText) and both precede
    // the highlight strokes (boxes stay visible on top).
    expect(spyCtx.fillRect.mock.invocationCallOrder[0]).toBeLessThan(
      spyCtx.fillText.mock.invocationCallOrder[0],
    );
    expect(spyCtx.fillText.mock.invocationCallOrder[0]).toBeLessThan(
      spyCtx.strokeRect.mock.invocationCallOrder[0],
    );
  });
});
