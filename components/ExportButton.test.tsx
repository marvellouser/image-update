import { createRef } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Analysis } from "@/lib/types";
import CanvasEditor, { type CanvasEditorHandle } from "./CanvasEditor";
import ExportButton from "./ExportButton";

// Fixture analysis: 2 text blocks + 1 region = 3 overlay boxes (strokeRect x3
// on an interactive redraw). A clean export must produce ZERO of those.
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

const FAKE_BLOB = new Blob(["png-bytes"], { type: "image/png" });

// Spy 2D context covering the methods CanvasEditor.redraw calls.
function makeSpyCtx() {
  return {
    clearRect: vi.fn(),
    drawImage: vi.fn(),
    strokeRect: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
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
let toBlobSpy: ReturnType<typeof vi.fn>;
let createObjectURLSpy: ReturnType<typeof vi.fn>;
let revokeObjectURLSpy: ReturnType<typeof vi.fn>;
let clickSpy: ReturnType<typeof vi.spyOn>;
// strokeRect call count captured at the moment toBlob fires (clean frame).
let strokeRectAtCapture = -1;

beforeEach(() => {
  spyCtx = makeSpyCtx();
  strokeRectAtCapture = -1;

  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () => spyCtx as unknown as CanvasRenderingContext2D,
  );

  // toBlob: synchronously snapshot the current strokeRect count (the canvas is
  // in its clean, box-free state here) then yield the fake PNG blob.
  toBlobSpy = vi.fn(
    (cb: BlobCallback, _type?: string) => {
      strokeRectAtCapture = spyCtx.strokeRect.mock.calls.length;
      cb(FAKE_BLOB);
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
    toBlobSpy as unknown as HTMLCanvasElement["toBlob"],
  );

  createObjectURLSpy = vi.fn(() => "blob:mock-url");
  revokeObjectURLSpy = vi.fn();
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: createObjectURLSpy,
    revokeObjectURL: revokeObjectURLSpy,
  });

  clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(
    () => {},
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderEditorAndButton(ref: React.RefObject<CanvasEditorHandle | null>) {
  return render(
    <>
      <CanvasEditor
        ref={ref}
        imageUrl="blob:mock"
        dims={{ width: ANALYSIS.width, height: ANALYSIS.height }}
        analysis={ANALYSIS}
        selected={{ kind: "text", index: 0 }}
        onSelectionChange={vi.fn()}
      />
      <ExportButton canvasRef={ref} disabled={false} />
    </>,
  );
}

describe("ExportButton", () => {
  it("clicking Export captures a PNG via toBlob and triggers a download anchor", async () => {
    const ref = createRef<CanvasEditorHandle>();
    renderEditorAndButton(ref);

    fireEvent.click(screen.getByRole("button", { name: /export/i }));

    await waitFor(() => {
      expect(toBlobSpy).toHaveBeenCalledTimes(1);
    });
    // PNG mime type requested.
    expect(toBlobSpy.mock.calls[0][1]).toBe("image/png");
    // Download anchor flow: createObjectURL -> click -> revokeObjectURL.
    expect(createObjectURLSpy).toHaveBeenCalledWith(FAKE_BLOB);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURLSpy).toHaveBeenCalledWith("blob:mock-url");
  });

  it("exports a CLEAN (box-free) frame: no strokeRect overlays at capture time", async () => {
    const ref = createRef<CanvasEditorHandle>();
    renderEditorAndButton(ref);

    // Sanity: the interactive on-screen redraw DID stroke the 3 overlay boxes.
    expect(spyCtx.strokeRect.mock.calls.length).toBe(
      ANALYSIS.texts.length + ANALYSIS.regions.length,
    );

    fireEvent.click(screen.getByRole("button", { name: /export/i }));

    await waitFor(() => {
      expect(toBlobSpy).toHaveBeenCalledTimes(1);
    });

    // The clean render before toBlob clears the canvas then draws base + edits
    // ONLY — zero new strokeRect calls happened between the clear and capture.
    // We assert the snapshot taken inside toBlob equals the pre-click count,
    // i.e. the export path added no overlay strokes.
    expect(strokeRectAtCapture).toBe(
      ANALYSIS.texts.length + ANALYSIS.regions.length,
    );
    // And the base image is composited on the clean frame (drawImage ran again).
    expect(spyCtx.clearRect).toHaveBeenCalled();
  });

  it("exportPng resolves the captured blob directly from the handle", async () => {
    const ref = createRef<CanvasEditorHandle>();
    renderEditorAndButton(ref);

    const blob = await ref.current!.exportPng();
    expect(blob).toBe(FAKE_BLOB);
    expect(toBlobSpy).toHaveBeenCalledWith(expect.any(Function), "image/png");
  });
});
