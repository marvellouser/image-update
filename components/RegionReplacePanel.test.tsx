import { createRef } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Analysis } from "@/lib/types";
import { computeFitRect } from "@/lib/canvas";
import RegionReplacePanel from "./RegionReplacePanel";
import CanvasEditor, {
  type CanvasEditorHandle,
} from "./CanvasEditor";

// Fixture analysis: 1 text block + 1 region.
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
  ],
  regions: [{ bbox: { x: 400, y: 300, w: 150, h: 150 }, description: "photo" }],
  summary: "A test image.",
};

const TOTAL_BOXES = ANALYSIS.texts.length + ANALYSIS.regions.length; // 2

describe("RegionReplacePanel", () => {
  // jsdom implements neither URL.createObjectURL nor a real Image decoder, so we
  // stub both. The Image stub resolves onload asynchronously with deterministic
  // natural dimensions (mirroring ImageUpload.test.tsx).
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:mock-url");
    URL.revokeObjectURL = vi.fn();
    vi.stubGlobal(
      "Image",
      class {
        onload: (() => void) | null = null;
        onerror: (() => void) | null = null;
        naturalWidth = 300;
        naturalHeight = 200;
        set src(_value: string) {
          queueMicrotask(() => this.onload?.());
        }
      },
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("decodes the chosen file and emits onReplace with the region index", async () => {
    const onReplace = vi.fn();
    render(
      <RegionReplacePanel
        index={0}
        region={ANALYSIS.regions[0]}
        onReplace={onReplace}
      />,
    );

    // The panel surfaces the region description and an upload control.
    expect(screen.getByTestId("region-replace-panel")).toHaveTextContent(
      "photo",
    );

    // Drive the embedded ImageUpload's hidden file input; the component creates
    // an object URL, decodes it via the (stubbed) Image loader, then emits.
    const input = screen.getByTestId("image-input") as HTMLInputElement;
    const file = new File(["x"], "replacement.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(onReplace).toHaveBeenCalledTimes(1));
    const [index, img] = onReplace.mock.calls[0];
    expect(index).toBe(0);
    expect(img.naturalWidth).toBe(300);
    expect(img.naturalHeight).toBe(200);
  });
});

// A spy 2D context covering only the methods CanvasEditor calls.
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

describe("CanvasEditor region replacement (F-005)", () => {
  let spyCtx: ReturnType<typeof makeSpyCtx>;

  beforeEach(() => {
    spyCtx = makeSpyCtx();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
      () => spyCtx as unknown as CanvasRenderingContext2D,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Build a fake decoded replacement image with known natural dimensions. */
  function makeReplacementImage(w: number, h: number): HTMLImageElement {
    return {
      naturalWidth: w,
      naturalHeight: h,
    } as unknown as HTMLImageElement;
  }

  it("composites a replacement image into the region bbox via drawImageToFit", () => {
    const img = makeReplacementImage(300, 200);
    const regionImages = new Map<number, HTMLImageElement>([[0, img]]);

    render(
      <CanvasEditor
        imageUrl="blob:mock"
        dims={{ width: ANALYSIS.width, height: ANALYSIS.height }}
        analysis={ANALYSIS}
        selected={null}
        onSelectionChange={vi.fn()}
        regionImages={regionImages}
      />,
    );

    // The base-image draw is async/absent in jsdom; the region composite is an
    // independent drawImage of the replacement image at the computed fit rect.
    const fit = computeFitRect(300, 200, ANALYSIS.regions[0].bbox);
    expect(spyCtx.drawImage).toHaveBeenCalledWith(
      img,
      fit.dx,
      fit.dy,
      fit.dw,
      fit.dh,
    );

    // The composite is drawn BEFORE the overlay highlight boxes (stays under).
    const composite = spyCtx.drawImage.mock.calls.findIndex(
      (c) => c[0] === img,
    );
    const compositeOrder =
      spyCtx.drawImage.mock.invocationCallOrder[composite];
    expect(compositeOrder).toBeLessThan(
      spyCtx.strokeRect.mock.invocationCallOrder[0],
    );
  });

  it("includes the region composite in the clean export but draws no boxes", async () => {
    // Make toBlob resolve so exportPng completes; the assertion is on the draw
    // calls captured during the box-free redraw, not the blob itself.
    vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
      function (this: HTMLCanvasElement, cb: BlobCallback) {
        cb(new Blob([], { type: "image/png" }));
      },
    );

    const img = makeReplacementImage(300, 200);
    const regionImages = new Map<number, HTMLImageElement>([[0, img]]);
    const ref = createRef<CanvasEditorHandle>();

    render(
      <CanvasEditor
        ref={ref}
        imageUrl="blob:mock"
        dims={{ width: ANALYSIS.width, height: ANALYSIS.height }}
        analysis={ANALYSIS}
        selected={null}
        onSelectionChange={vi.fn()}
        regionImages={regionImages}
      />,
    );

    // Interactive renders so far produced exactly one box stroke per box.
    const strokesBefore = spyCtx.strokeRect.mock.calls.length;
    expect(strokesBefore).toBe(TOTAL_BOXES);
    // Order of the LAST interactive box stroke before export begins.
    const lastBoxBeforeExport =
      spyCtx.strokeRect.mock.invocationCallOrder[strokesBefore - 1];

    await ref.current?.exportPng();

    // exportPng runs redraw(false) [clean] then redraw(true) [restore]. Find the
    // FIRST box stroke produced by the restore pass: everything between the last
    // pre-export stroke and this one belongs to the clean (box-free) export.
    const restoreBoxOrder = spyCtx.strokeRect.mock.invocationCallOrder.find(
      (o) => o > lastBoxBeforeExport,
    ) as number;
    expect(restoreBoxOrder).toBeGreaterThan(lastBoxBeforeExport);

    // The clean export composited the region (drawImageToFit) at the fit rect,
    // and did so WITHOUT any intervening box stroke -> box-free region export.
    const fit = computeFitRect(300, 200, ANALYSIS.regions[0].bbox);
    const cleanComposite = spyCtx.drawImage.mock.calls.find((c, i) => {
      const order = spyCtx.drawImage.mock.invocationCallOrder[i];
      return (
        c[0] === img && order > lastBoxBeforeExport && order < restoreBoxOrder
      );
    });
    expect(cleanComposite).toEqual([img, fit.dx, fit.dy, fit.dw, fit.dh]);
  });
});
