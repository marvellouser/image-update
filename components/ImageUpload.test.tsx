import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ImageUpload from "./ImageUpload";

// jsdom does not implement URL.createObjectURL / revokeObjectURL nor a real
// Image decoder, so we stub them. The Image stub resolves onload synchronously
// with deterministic natural dimensions.
let createObjectURL: ReturnType<typeof vi.fn>;
let revokeObjectURL: ReturnType<typeof vi.fn>;

beforeEach(() => {
  createObjectURL = vi.fn(() => "blob:mock-url");
  revokeObjectURL = vi.fn();
  URL.createObjectURL = createObjectURL;
  URL.revokeObjectURL = revokeObjectURL;

  vi.stubGlobal(
    "Image",
    class {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = 600;
      naturalHeight = 300;
      set src(_value: string) {
        // Fire load asynchronously to mirror real <img> decode timing.
        queueMicrotask(() => this.onload?.());
      }
    },
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function makeFile(name: string, type: string, content = "x"): File {
  return new File([content], name, { type });
}

describe("ImageUpload", () => {
  it("renders a dropzone and a hidden file input", () => {
    render(<ImageUpload onSelect={vi.fn()} />);
    expect(
      screen.getByRole("button", { name: /upload an image/i }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("image-input")).toBeInTheDocument();
  });

  it("emits onSelect with file, object URL and dims when a valid image is picked", async () => {
    const onSelect = vi.fn();
    render(<ImageUpload onSelect={onSelect} />);

    const input = screen.getByTestId("image-input") as HTMLInputElement;
    const file = makeFile("photo.png", "image/png");
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
    expect(onSelect).toHaveBeenCalledWith(file, "blob:mock-url", {
      width: 600,
      height: 300,
    });
    // Preview rendered from the object URL.
    expect(
      screen.getByRole("img", { name: /selected image preview/i }),
    ).toHaveAttribute("src", "blob:mock-url");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("rejects a non-image file with a visible message and does not emit onSelect", async () => {
    const onSelect = vi.fn();
    render(<ImageUpload onSelect={onSelect} />);

    const input = screen.getByTestId("image-input") as HTMLInputElement;
    const file = makeFile("notes.txt", "text/plain");
    fireEvent.change(input, { target: { files: [file] } });

    expect(await screen.findByRole("alert")).toHaveTextContent(/not an image/i);
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
  });

  it("keeps only the first file when multiple are dropped (single-image)", async () => {
    const onSelect = vi.fn();
    render(<ImageUpload onSelect={onSelect} />);

    const dropzone = screen.getByRole("button", { name: /upload an image/i });
    const first = makeFile("a.png", "image/png");
    const second = makeFile("b.png", "image/png");
    fireEvent.drop(dropzone, { dataTransfer: { files: [first, second] } });

    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(1));
    expect(onSelect.mock.calls[0][0]).toBe(first);
  });
});
