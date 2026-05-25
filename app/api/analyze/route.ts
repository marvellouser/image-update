/**
 * POST /api/analyze — the single AI ingress (HARD constraint #1).
 *
 * Accepts a multipart/form-data upload with an `image` file, hands the bytes
 * to {@link analyzeImage} (which spawns the local claude CLI), and returns the
 * schema-valid Analysis JSON (guidance §5).
 *
 * Runs on the Node runtime because the underlying wrapper uses
 * node:child_process / node:fs / node:os, which are unavailable on Edge.
 */

import { NextResponse } from "next/server";

import { analyzeImage, AnalyzeTimeoutError } from "@/lib/claude";

export const runtime = "nodejs";

/** Map a known image MIME type to a file extension for the temp file name. */
function extForMimeType(mimeType: string): string {
  switch (mimeType) {
    case "image/png":
      return ".png";
    case "image/jpeg":
    case "image/jpg":
      return ".jpg";
    case "image/webp":
      return ".webp";
    case "image/gif":
      return ".gif";
    default:
      return ".png";
  }
}

export async function POST(request: Request): Promise<NextResponse> {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "expected multipart/form-data request body" },
      { status: 400 },
    );
  }

  const file = formData.get("image");
  if (!(file instanceof File)) {
    return NextResponse.json(
      { error: "missing `image` file field" },
      { status: 400 },
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  if (buffer.byteLength === 0) {
    return NextResponse.json(
      { error: "uploaded image is empty" },
      { status: 400 },
    );
  }

  const ext = extForMimeType(file.type);

  try {
    const analysis = await analyzeImage(buffer, ext);
    return NextResponse.json(analysis, { status: 200 });
  } catch (err) {
    if (err instanceof AnalyzeTimeoutError) {
      return NextResponse.json(
        { error: "analysis timed out" },
        { status: 504 },
      );
    }
    const message = err instanceof Error ? err.message : "analysis failed";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
