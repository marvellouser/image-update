import { describe, expect, it, vi } from "vitest";

import {
  computeFitRect,
  drawImageToFit,
  pointInBbox,
  sampleEdgeColor,
  type DrawImageTarget,
  type ImageDataSource,
} from "@/lib/canvas";
import type { Bbox } from "@/lib/types";

const bbox: Bbox = { x: 10, y: 20, w: 100, h: 50 };

/** Build a minimal ImageData-like object filled with one RGBA color. */
function uniformImageData(
  width: number,
  height: number,
  [r, g, b, a]: [number, number, number, number],
): ImageData {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    const idx = i * 4;
    data[idx] = r;
    data[idx + 1] = g;
    data[idx + 2] = b;
    data[idx + 3] = a;
  }
  return { data, width, height, colorSpace: "srgb" } as ImageData;
}

describe("pointInBbox", () => {
  it("returns true for a point strictly inside", () => {
    expect(pointInBbox(50, 40, bbox)).toBe(true);
  });

  it("returns false for points outside on every side", () => {
    expect(pointInBbox(5, 40, bbox)).toBe(false); // left
    expect(pointInBbox(200, 40, bbox)).toBe(false); // right
    expect(pointInBbox(50, 5, bbox)).toBe(false); // above
    expect(pointInBbox(50, 200, bbox)).toBe(false); // below
  });

  it("treats all four borders as inside (inclusive edges)", () => {
    expect(pointInBbox(bbox.x, bbox.y, bbox)).toBe(true); // top-left corner
    expect(pointInBbox(bbox.x + bbox.w, bbox.y + bbox.h, bbox)).toBe(true); // bottom-right corner
    expect(pointInBbox(bbox.x, 40, bbox)).toBe(true); // left edge
    expect(pointInBbox(bbox.x + bbox.w, 40, bbox)).toBe(true); // right edge
  });
});

describe("sampleEdgeColor", () => {
  it("returns the uniform fill color as #RRGGBB on a solid region", () => {
    const ctx: ImageDataSource = {
      getImageData: vi.fn(() => uniformImageData(8, 8, [192, 57, 43, 255])),
    };
    // #C0392B == rgb(192,57,43)
    expect(sampleEdgeColor(ctx, { x: 0, y: 0, w: 8, h: 8 })).toBe("#c0392b");
  });

  it("ignores fully transparent pixels and returns #000000 when all transparent", () => {
    const ctx: ImageDataSource = {
      getImageData: vi.fn(() => uniformImageData(4, 4, [255, 255, 255, 0])),
    };
    expect(sampleEdgeColor(ctx, { x: 0, y: 0, w: 4, h: 4 })).toBe("#000000");
  });

  it("samples only the perimeter, not the interior fill", () => {
    // Build a 4x4 where the border is red and the interior is blue.
    const width = 4;
    const height = 4;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let row = 0; row < height; row += 1) {
      for (let col = 0; col < width; col += 1) {
        const idx = (row * width + col) * 4;
        const onEdge =
          row === 0 || row === height - 1 || col === 0 || col === width - 1;
        const [r, g, b] = onEdge ? [255, 0, 0] : [0, 0, 255];
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }
    const imageData = { data, width, height, colorSpace: "srgb" } as ImageData;
    const ctx: ImageDataSource = { getImageData: vi.fn(() => imageData) };
    // All perimeter pixels are pure red -> #ff0000 (interior blue ignored).
    expect(sampleEdgeColor(ctx, { x: 0, y: 0, w: 4, h: 4 })).toBe("#ff0000");
  });
});

describe("computeFitRect", () => {
  it("fits a landscape source by width and centers vertically", () => {
    // src 200x100 (ar 2) into 100x100 -> scale 0.5 -> 100x50, centered.
    const rect = computeFitRect(200, 100, { x: 0, y: 0, w: 100, h: 100 });
    expect(rect).toEqual({ dx: 0, dy: 25, dw: 100, dh: 50 });
  });

  it("fits a portrait source by height and centers horizontally", () => {
    // src 100x200 (ar 0.5) into 100x100 -> scale 0.5 -> 50x100, centered.
    const rect = computeFitRect(100, 200, { x: 0, y: 0, w: 100, h: 100 });
    expect(rect).toEqual({ dx: 25, dy: 0, dw: 50, dh: 100 });
  });

  it("honors a non-zero bbox origin", () => {
    const rect = computeFitRect(50, 50, { x: 10, y: 20, w: 100, h: 100 });
    // square src into square box -> fills box, no centering offset beyond origin.
    expect(rect).toEqual({ dx: 10, dy: 20, dw: 100, dh: 100 });
  });

  it("returns a zero-size rect at bbox origin for a degenerate source", () => {
    const rect = computeFitRect(0, 0, { x: 5, y: 7, w: 100, h: 100 });
    expect(rect).toEqual({ dx: 5, dy: 7, dw: 0, dh: 0 });
  });
});

describe("drawImageToFit", () => {
  it("invokes drawImage with the computed fit rect", () => {
    const drawImage = vi.fn();
    const ctx: DrawImageTarget = { drawImage };
    const img = {} as CanvasImageSource;

    const rect = drawImageToFit(ctx, img, 200, 100, { x: 0, y: 0, w: 100, h: 100 });

    expect(rect).toEqual({ dx: 0, dy: 25, dw: 100, dh: 50 });
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect(drawImage).toHaveBeenCalledWith(img, 0, 25, 100, 50);
  });

  it("does not draw a degenerate (zero-size) image", () => {
    const drawImage = vi.fn();
    const ctx: DrawImageTarget = { drawImage };
    const img = {} as CanvasImageSource;

    const rect = drawImageToFit(ctx, img, 0, 0, { x: 0, y: 0, w: 100, h: 100 });

    expect(rect.dw).toBe(0);
    expect(rect.dh).toBe(0);
    expect(drawImage).not.toHaveBeenCalled();
  });
});
