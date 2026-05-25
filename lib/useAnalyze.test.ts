import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Analysis } from "@/lib/types";
import { useAnalyze } from "@/lib/useAnalyze";

const FIXTURE: Analysis = {
  width: 800,
  height: 600,
  texts: [
    {
      content: "Hello",
      bbox: { x: 10, y: 20, w: 100, h: 40 },
      approx_font_px: 32,
      color_hex: "#111111",
      align: "left",
    },
  ],
  regions: [{ bbox: { x: 200, y: 300, w: 150, h: 150 }, description: "photo" }],
  summary: "A test image.",
};

function jsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body,
  } as unknown as Response;
}

function makeFile(): File {
  return new File(["x"], "photo.png", { type: "image/png" });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("useAnalyze", () => {
  it("posts multipart to /api/analyze and exposes the parsed analysis on success", async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init: RequestInit) => jsonResponse(FIXTURE),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useAnalyze());

    expect(result.current.status).toBe("idle");
    expect(result.current.analysis).toBeNull();

    await act(async () => {
      await result.current.analyze(makeFile());
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/analyze");
    expect(init.method).toBe("POST");
    expect(init.body).toBeInstanceOf(FormData);
    expect((init.body as FormData).get("image")).toBeInstanceOf(File);

    await waitFor(() => expect(result.current.status).toBe("success"));
    expect(result.current.analysis).toEqual(FIXTURE);
    expect(result.current.error).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it("captures the server error message and enters the error state on failure", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ error: "analysis timed out" }, false, 504),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useAnalyze());

    await act(async () => {
      await result.current.analyze(makeFile());
    });

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.error).toBe("analysis timed out");
    expect(result.current.analysis).toBeNull();
    expect(result.current.loading).toBe(false);
  });

  it("cancel() aborts the in-flight request and returns to idle without error", async () => {
    // A fetch that rejects with an AbortError when the signal fires, mirroring
    // the real fetch abort behaviour.
    const fetchMock = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => {
            reject(
              new DOMException("The operation was aborted.", "AbortError"),
            );
          });
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useAnalyze());

    let pending: Promise<void> | undefined;
    act(() => {
      pending = result.current.analyze(makeFile());
    });

    await waitFor(() => expect(result.current.status).toBe("loading"));

    await act(async () => {
      result.current.cancel();
      await pending;
    });

    expect(result.current.status).toBe("idle");
    expect(result.current.error).toBeNull();
    expect(result.current.analysis).toBeNull();
  });
});
