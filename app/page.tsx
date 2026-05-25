"use client";

import { useCallback, useRef, useState } from "react";
import ImageUpload, { type ImageDims } from "@/components/ImageUpload";
import CanvasEditor, {
  type Selection,
  type CanvasEditorHandle,
} from "@/components/CanvasEditor";
import TextEditPanel from "@/components/TextEditPanel";
import AnalysisPanel from "@/components/AnalysisPanel";
import RegionReplacePanel from "@/components/RegionReplacePanel";
import ExportButton from "@/components/ExportButton";
import { useAnalyze } from "@/lib/useAnalyze";
import type { TextEdit } from "@/lib/types";

/**
 * Current image selection, lifted to the page so later tasks (analyze, canvas
 * overlay, text-edit, export) can read/extend a single source of truth.
 */
interface SelectedImage {
  file: File;
  objectUrl: string;
  dims: ImageDims;
}

export default function Home() {
  const [image, setImage] = useState<SelectedImage | null>(null);
  // Single selection source-of-truth (planning-notes N+1 decision): the page
  // owns the selected overlay box; CanvasEditor and future AnalysisPanel are
  // both views/controllers of this one value.
  const [selected, setSelected] = useState<Selection | null>(null);
  // Non-destructive text edits, keyed by the text block's index in
  // analysis.texts (planning-notes N+1 decision: overrides held client-side and
  // applied in CanvasEditor.redraw; base image untouched, edits replayable).
  const [edits, setEdits] = useState<Map<number, TextEdit>>(new Map());
  // Non-destructive region replacements (F-005), keyed by the region's index in
  // analysis.regions. Held client-side and composited in CanvasEditor.redraw via
  // drawImageToFit; the base image stays intact and replacements are replayable.
  const [regionImages, setRegionImages] = useState<
    Map<number, HTMLImageElement>
  >(new Map());

  // Imperative handle to the canvas for box-free PNG export (F-006).
  const canvasRef = useRef<CanvasEditorHandle | null>(null);

  const { analysis, status, error, analyze, cancel } = useAnalyze();

  // Merge one TextEdit override into the edits Map (immutable update so the
  // CanvasEditor's redraw effect sees a new Map reference and re-runs).
  const handleEditChange = useCallback((edit: TextEdit) => {
    setEdits((prev) => {
      const next = new Map(prev);
      next.set(Number(edit.id), edit);
      return next;
    });
  }, []);

  // Store a decoded replacement image for a region (immutable update so the
  // CanvasEditor's redraw effect sees a new Map reference and re-runs).
  const handleRegionReplace = useCallback(
    (index: number, img: HTMLImageElement) => {
      setRegionImages((prev) => {
        const next = new Map(prev);
        next.set(index, img);
        return next;
      });
    },
    [],
  );

  // Drop any replacement applied to a region.
  const handleRegionClear = useCallback((index: number) => {
    setRegionImages((prev) => {
      if (!prev.has(index)) return prev;
      const next = new Map(prev);
      next.delete(index);
      return next;
    });
  }, []);

  const handleSelect = useCallback(
    (file: File, objectUrl: string, dims: ImageDims) => {
      setImage({ file, objectUrl, dims });
      setSelected(null);
      setEdits(new Map());
      setRegionImages(new Map());
      // Trigger analysis immediately on upload (the only AI ingress).
      void analyze(file);
    },
    [analyze],
  );

  const handleRetry = useCallback(() => {
    if (image) {
      setSelected(null);
      setEdits(new Map());
      setRegionImages(new Map());
      void analyze(image.file);
    }
  }, [analyze, image]);

  return (
    <main>
      <h1>Image Editor</h1>
      <p>Upload an image to get started.</p>
      <ImageUpload onSelect={handleSelect} />

      {image && (
        <p>
          Selected: {image.file.name} ({image.dims.width}x{image.dims.height})
        </p>
      )}

      {status === "loading" && (
        <div role="status" style={{ marginTop: "1rem" }}>
          <p>Analyzing image… this can take ~15 seconds.</p>
          <button type="button" onClick={cancel}>
            Cancel
          </button>
        </div>
      )}

      {status === "error" && (
        <div role="alert" style={{ marginTop: "1rem", color: "#b91c1c" }}>
          <p>Analysis failed: {error}</p>
          <button type="button" onClick={handleRetry}>
            Retry
          </button>
        </div>
      )}

      {image && status === "success" && analysis && (
        <div style={{ marginTop: "1rem" }}>
          <div style={{ marginBottom: "0.5rem" }}>
            {/* Enabled once an analysis exists; exports a box-free PNG. */}
            <ExportButton canvasRef={canvasRef} disabled={!analysis} />
          </div>
          <div
            style={{ display: "flex", gap: "1rem", alignItems: "flex-start" }}
          >
            <AnalysisPanel
              analysis={analysis}
              selected={selected}
              onSelect={setSelected}
            />
            <CanvasEditor
              ref={canvasRef}
              imageUrl={image.objectUrl}
              dims={image.dims}
              analysis={analysis}
              selected={selected}
              onSelectionChange={setSelected}
              edits={edits}
              regionImages={regionImages}
            />
            {selected?.kind === "text" && analysis.texts[selected.index] && (
              <TextEditPanel
                index={selected.index}
                block={analysis.texts[selected.index]}
                edit={edits.get(selected.index) ?? null}
                onChange={handleEditChange}
              />
            )}
            {selected?.kind === "region" &&
              analysis.regions[selected.index] && (
                <RegionReplacePanel
                  index={selected.index}
                  region={analysis.regions[selected.index]}
                  hasReplacement={regionImages.has(selected.index)}
                  onReplace={handleRegionReplace}
                  onClear={handleRegionClear}
                />
              )}
          </div>
        </div>
      )}
    </main>
  );
}
