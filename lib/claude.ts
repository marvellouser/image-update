/**
 * Backend wrapper around the local `claude` CLI for multimodal image analysis.
 *
 * This module is the ONLY ingress to the AI (HARD constraint): the frontend
 * never talks to claude directly. It reproduces the empirically verified CLI
 * contract (guidance spec §4):
 *
 *   claude -p "<prompt with ABSOLUTE image path + JSON shape>" \
 *     --output-format json --allowedTools "Read"
 *
 * The CLI writes a wrapper object to stdout:
 *   { "type": "result", "result": "<inner JSON string>", ... }
 * so we must: parse stdout -> take `.result` (a string) -> JSON.parse that
 * string -> validate against the Analysis shape (guidance spec §5).
 *
 * The spawn implementation is injectable so unit tests can exercise the
 * parsing/validation/timeout logic without invoking the real CLI.
 */

import { spawn as nodeSpawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { Analysis } from "@/lib/types";

/** Hard timeout for the child process, in milliseconds (guidance §4: ~60s). */
export const ANALYZE_TIMEOUT_MS = 60_000;

/** The CLI binary name; spawned from PATH. */
const CLAUDE_BIN = "reclaude";

/**
 * Error thrown when the child process does not finish within
 * {@link ANALYZE_TIMEOUT_MS}. Distinct type so the Route Handler can map it to
 * an HTTP 504 instead of a generic 502.
 */
export class AnalyzeTimeoutError extends Error {
  constructor(message = "claude CLI analysis timed out") {
    super(message);
    this.name = "AnalyzeTimeoutError";
  }
}

/**
 * Minimal structural subset of a Node child process that this module relies
 * on. Lets tests provide a fake without depending on the full ChildProcess
 * surface.
 */
export interface SpawnedChild {
  stdout: { on(event: "data", listener: (chunk: unknown) => void): unknown };
  stderr: { on(event: "data", listener: (chunk: unknown) => void): unknown };
  on(event: "error", listener: (err: Error) => void): unknown;
  on(event: "close", listener: (code: number | null) => void): unknown;
  kill(signal?: NodeJS.Signals): boolean;
}

/** Signature of an injectable spawn function. */
export type SpawnFn = (command: string, args: string[]) => SpawnedChild;

/** Options for {@link analyzeImage}, primarily for dependency injection in tests. */
export interface AnalyzeOptions {
  /** Override the spawn implementation (tests inject a mock). */
  spawnFn?: SpawnFn;
  /** Override the timeout (ms). Defaults to {@link ANALYZE_TIMEOUT_MS}. */
  timeoutMs?: number;
}

/** The default spawn implementation backed by node:child_process. */
const defaultSpawn: SpawnFn = (command, args) =>
  nodeSpawn(command, args) as unknown as SpawnedChild;

/**
 * Build the prompt sent to the CLI. References the image by ABSOLUTE path so
 * the Read tool can resolve it, and pins the exact §5 field names so the inner
 * JSON is directly assignable to {@link Analysis}.
 */
export function buildPrompt(absImagePath: string): string {
  return [
    `Read the image at the absolute path: ${absImagePath}`,
    "Analyze it and return ONLY a single JSON object (no prose, no markdown fences) that EXACTLY matches this shape:",
    "{",
    '  "width": <number, image width in pixels>,',
    '  "height": <number, image height in pixels>,',
    '  "texts": [',
    "    {",
    '      "content": <string, the recognized text>,',
    '      "bbox": { "x": <number>, "y": <number>, "w": <number>, "h": <number> },',
    '      "approx_font_px": <number, estimated font size in pixels>,',
    '      "color_hex": <string, fill color like "#RRGGBB">,',
    '      "align": <"left" | "center" | "right">,',
    '      "description": <string, short label e.g. "main title">',
    "    }",
    "  ],",
    '  "regions": [',
    "    {",
    '      "bbox": { "x": <number>, "y": <number>, "w": <number>, "h": <number> },',
    '      "description": <string, what occupies this replaceable region>',
    "    }",
    "  ],",
    '  "summary": <string, one-sentence description of the whole image>',
    "}",
    "Origin of bbox coordinates is the top-left corner, in image pixels.",
    "Return the JSON object and nothing else.",
  ].join("\n");
}

/**
 * Defensively strip a leading/trailing markdown code fence (```json ... ```)
 * the model may add despite instructions, then return the bare JSON text.
 */
export function stripCodeFences(text: string): string {
  const trimmed = text.trim();
  if (!trimmed.startsWith("```")) {
    return trimmed;
  }
  // Drop the opening fence line (``` or ```json) and a trailing fence line.
  const withoutOpen = trimmed.replace(/^```[a-zA-Z]*\s*\n?/, "");
  const withoutClose = withoutOpen.replace(/\n?```$/, "");
  return withoutClose.trim();
}

/** Type guard for a finite number. */
function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Validate that an arbitrary parsed value matches the {@link Analysis} shape.
 * Throws a descriptive Error on the first missing/ill-typed field.
 */
export function validateAnalysis(value: unknown): Analysis {
  if (typeof value !== "object" || value === null) {
    throw new Error("analysis is not an object");
  }
  const obj = value as Record<string, unknown>;

  if (!isFiniteNumber(obj.width) || !isFiniteNumber(obj.height)) {
    throw new Error("analysis.width/height must be finite numbers");
  }
  if (!Array.isArray(obj.texts)) {
    throw new Error("analysis.texts must be an array");
  }
  if (!Array.isArray(obj.regions)) {
    throw new Error("analysis.regions must be an array");
  }
  if (typeof obj.summary !== "string") {
    throw new Error("analysis.summary must be a string");
  }
  return obj as unknown as Analysis;
}

/**
 * Parse the raw stdout produced by the CLI into a validated {@link Analysis}.
 *
 * Pipeline: JSON.parse(wrapper) -> take `.result` (string) -> strip fences ->
 * JSON.parse(inner) -> validateAnalysis.
 */
export function parseCliOutput(stdout: string): Analysis {
  let wrapper: unknown;
  try {
    wrapper = JSON.parse(stdout);
  } catch {
    throw new Error("failed to parse claude CLI stdout as JSON");
  }
  if (typeof wrapper !== "object" || wrapper === null) {
    throw new Error("claude CLI output is not a wrapper object");
  }
  const result = (wrapper as Record<string, unknown>).result;
  if (typeof result !== "string") {
    throw new Error("claude CLI wrapper missing string `result` field");
  }

  const inner = stripCodeFences(result);
  let parsed: unknown;
  try {
    parsed = JSON.parse(inner);
  } catch {
    throw new Error("failed to parse inner analysis JSON from `result`");
  }
  return validateAnalysis(parsed);
}

/** Coerce a stdout/stderr chunk (Buffer | string | unknown) into a string. */
function chunkToString(chunk: unknown): string {
  if (typeof chunk === "string") {
    return chunk;
  }
  if (chunk instanceof Uint8Array || Buffer.isBuffer(chunk)) {
    return Buffer.from(chunk).toString("utf8");
  }
  return String(chunk ?? "");
}

/**
 * Write the image buffer to a temp file, spawn the claude CLI with the
 * verified flags, and return the parsed, validated {@link Analysis}.
 *
 * The temp file is always unlinked in a finally block. On timeout the child is
 * killed and {@link AnalyzeTimeoutError} is thrown; on non-zero exit or parse
 * failure a descriptive Error is thrown (never an uncaught throw).
 *
 * @param image  Raw image bytes from the upload.
 * @param ext    File extension including the dot (e.g. ".png"). Used only for
 *               the temp file name so the Read tool sees a sensible suffix.
 */
export async function analyzeImage(
  image: Buffer,
  ext = ".png",
  options: AnalyzeOptions = {},
): Promise<Analysis> {
  const spawnFn = options.spawnFn ?? defaultSpawn;
  const timeoutMs = options.timeoutMs ?? ANALYZE_TIMEOUT_MS;

  const dir = await mkdtemp(path.join(tmpdir(), "image-analyze-"));
  const safeExt = ext.startsWith(".") ? ext : `.${ext}`;
  const absImagePath = path.join(dir, `${randomBytes(8).toString("hex")}${safeExt}`);

  try {
    await writeFile(absImagePath, image);

    const prompt = buildPrompt(absImagePath);
    const args = [
      "-p",
      prompt,
      "--output-format",
      "json",
      "--allowedTools",
      "Read",
    ];

    const analysis = await new Promise<Analysis>((resolve, reject) => {
      let child: SpawnedChild;
      try {
        child = spawnFn(CLAUDE_BIN, args);
      } catch (err) {
        reject(
          new Error(
            `failed to spawn claude CLI: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
        return;
      }

      let stdout = "";
      let stderr = "";
      let settled = false;

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        try {
          child.kill("SIGKILL");
        } catch {
          // ignore kill failures
        }
        reject(new AnalyzeTimeoutError());
      }, timeoutMs);

      child.stdout.on("data", (chunk) => {
        stdout += chunkToString(chunk);
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunkToString(chunk);
      });

      child.on("error", (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(
          new Error(
            `claude CLI process error: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
      });

      child.on("close", (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (code !== 0) {
          const detail = stderr.trim() || `exit code ${code ?? "null"}`;
          reject(new Error(`claude CLI exited with error: ${detail}`));
          return;
        }
        try {
          resolve(parseCliOutput(stdout));
        } catch (err) {
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    });

    return analysis;
  } finally {
    // Best-effort cleanup of the temp directory + file; swallow errors.
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}
