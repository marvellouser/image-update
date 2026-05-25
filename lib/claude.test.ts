import { afterEach, describe, expect, it, vi } from "vitest";

import {
  analyzeImage,
  AnalyzeTimeoutError,
  buildPrompt,
  parseCliOutput,
  stripCodeFences,
  validateAnalysis,
  type SpawnedChild,
  type SpawnFn,
} from "@/lib/claude";
import type { Analysis } from "@/lib/types";

/** A valid Analysis object matching guidance §5. */
const validAnalysis: Analysis = {
  width: 600,
  height: 300,
  texts: [
    {
      content: "夏季大促 SALE",
      bbox: { x: 40, y: 42, w: 330, h: 52 },
      approx_font_px: 48,
      color_hex: "#C0392B",
      align: "left",
      description: "主标题",
    },
  ],
  regions: [
    { bbox: { x: 0, y: 0, w: 0, h: 0 }, description: "产品图区域" },
  ],
  summary: "一张夏季促销海报",
};

/**
 * Build a fake child process plus a spawn function returning it. Captures the
 * argv passed to spawn, and exposes emit helpers to drive stdout/close/error.
 */
function makeFakeChild() {
  const kill = vi.fn(() => true);
  let capturedArgs: string[] = [];

  // Each channel buffers values emitted before a listener is attached and
  // replays them on registration. This removes the ordering race between the
  // module's async temp-file write (which delays listener registration) and
  // the test driving events. Events emitted later are delivered immediately.
  function channel<T>() {
    const listeners: Array<(arg: T) => void> = [];
    const pending: T[] = [];
    return {
      on(_event: string, listener: (arg: T) => void) {
        listeners.push(listener);
        for (const value of pending.splice(0)) listener(value);
      },
      emit(value: T) {
        if (listeners.length === 0) {
          pending.push(value);
          return;
        }
        for (const listener of listeners) listener(value);
      },
    };
  }

  const stdout = channel<unknown>();
  const stderr = channel<unknown>();
  const closeCh = channel<number | null>();
  const errorCh = channel<Error>();

  const child: SpawnedChild = {
    stdout: { on: (event, listener) => (stdout.on(event, listener), child.stdout) },
    stderr: { on: (event, listener) => (stderr.on(event, listener), child.stderr) },
    on(event, listener) {
      if (event === "close") closeCh.on(event, listener as (arg: number | null) => void);
      else errorCh.on(event, listener as (arg: Error) => void);
      return child;
    },
    kill,
  };

  const spawnFn: SpawnFn = (_command, args) => {
    capturedArgs = args;
    return child;
  };

  return {
    spawnFn,
    kill,
    getArgs: () => capturedArgs,
    emitStdout: (chunk: string | Buffer) => stdout.emit(chunk),
    emitStderr: (chunk: string | Buffer) => stderr.emit(chunk),
    emitClose: (code: number | null) => closeCh.emit(code),
    emitError: (err: Error) => errorCh.emit(err),
  };
}

/** Wrap an inner JSON string as the CLI's stdout wrapper object. */
function wrapResult(inner: string): string {
  return JSON.stringify({ type: "result", result: inner, subtype: "success" });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("buildPrompt", () => {
  it("embeds the absolute image path and required field names", () => {
    const prompt = buildPrompt("/tmp/abc/img.png");
    expect(prompt).toContain("/tmp/abc/img.png");
    expect(prompt).toContain('"width"');
    expect(prompt).toContain('"texts"');
    expect(prompt).toContain('"regions"');
    expect(prompt).toContain('"summary"');
  });
});

describe("stripCodeFences", () => {
  it("returns bare JSON untouched", () => {
    expect(stripCodeFences('{"a":1}')).toBe('{"a":1}');
  });

  it("strips ```json fences", () => {
    expect(stripCodeFences('```json\n{"a":1}\n```')).toBe('{"a":1}');
  });

  it("strips bare ``` fences", () => {
    expect(stripCodeFences('```\n{"a":1}\n```')).toBe('{"a":1}');
  });
});

describe("validateAnalysis", () => {
  it("accepts a valid Analysis", () => {
    expect(validateAnalysis(validAnalysis)).toEqual(validAnalysis);
  });

  it("rejects missing numeric dimensions", () => {
    expect(() => validateAnalysis({ ...validAnalysis, width: "x" })).toThrow(
      /width\/height/,
    );
  });

  it("rejects non-array texts", () => {
    expect(() => validateAnalysis({ ...validAnalysis, texts: {} })).toThrow(
      /texts/,
    );
  });
});

describe("parseCliOutput", () => {
  it("parses the wrapper -> result -> inner JSON", () => {
    const stdout = wrapResult(JSON.stringify(validAnalysis));
    expect(parseCliOutput(stdout)).toEqual(validAnalysis);
  });

  it("parses fenced inner JSON", () => {
    const stdout = wrapResult("```json\n" + JSON.stringify(validAnalysis) + "\n```");
    expect(parseCliOutput(stdout)).toEqual(validAnalysis);
  });

  it("throws when stdout is not JSON", () => {
    expect(() => parseCliOutput("not json")).toThrow(/stdout as JSON/);
  });

  it("throws when wrapper lacks a string result", () => {
    expect(() => parseCliOutput(JSON.stringify({ type: "result" }))).toThrow(
      /missing string `result`/,
    );
  });

  it("throws when inner result is malformed JSON", () => {
    expect(() => parseCliOutput(wrapResult("{ not valid"))).toThrow(
      /inner analysis JSON/,
    );
  });
});

describe("analyzeImage", () => {
  it("spawns with the verified CLI flags and resolves a parsed Analysis (happy path)", async () => {
    const fake = makeFakeChild();
    const promise = analyzeImage(Buffer.from("fake-png"), ".png", {
      spawnFn: fake.spawnFn,
    });

    fake.emitStdout(wrapResult(JSON.stringify(validAnalysis)));
    fake.emitClose(0);

    await expect(promise).resolves.toEqual(validAnalysis);

    const args = fake.getArgs();
    expect(args).toContain("-p");
    expect(args).toContain("--output-format");
    expect(args).toContain("json");
    expect(args).toContain("--allowedTools");
    expect(args).toContain("Read");
  });

  it("handles markdown-fenced inner JSON from the model", async () => {
    const fake = makeFakeChild();
    const promise = analyzeImage(Buffer.from("fake-png"), ".png", {
      spawnFn: fake.spawnFn,
    });
    fake.emitStdout(wrapResult("```json\n" + JSON.stringify(validAnalysis) + "\n```"));
    fake.emitClose(0);
    await expect(promise).resolves.toEqual(validAnalysis);
  });

  it("rejects on a non-zero CLI exit, surfacing stderr", async () => {
    const fake = makeFakeChild();
    const promise = analyzeImage(Buffer.from("fake-png"), ".png", {
      spawnFn: fake.spawnFn,
    });
    fake.emitStderr("claude: command failed");
    fake.emitClose(1);
    await expect(promise).rejects.toThrow(/command failed/);
  });

  it("rejects on malformed inner JSON even with a clean exit", async () => {
    const fake = makeFakeChild();
    const promise = analyzeImage(Buffer.from("fake-png"), ".png", {
      spawnFn: fake.spawnFn,
    });
    fake.emitStdout(wrapResult("{ not valid json"));
    fake.emitClose(0);
    await expect(promise).rejects.toThrow(/inner analysis JSON/);
  });

  it("kills the child and rejects with AnalyzeTimeoutError on timeout", async () => {
    const fake = makeFakeChild();
    const promise = analyzeImage(Buffer.from("fake-png"), ".png", {
      spawnFn: fake.spawnFn,
      timeoutMs: 20,
    });
    // Never emit close; let the real (short) timer fire.
    await expect(promise).rejects.toBeInstanceOf(AnalyzeTimeoutError);
    expect(fake.kill).toHaveBeenCalled();
  });
});
