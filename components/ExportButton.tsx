"use client";

import { useCallback, useState, type RefObject } from "react";
import type { CanvasEditorHandle } from "@/components/CanvasEditor";
import { downloadBlob, defaultExportFilename } from "@/lib/exportCanvas";

export interface ExportButtonProps {
  /** Ref to the CanvasEditor's imperative handle (exposes `exportPng`). */
  canvasRef: RefObject<CanvasEditorHandle | null>;
  /**
   * Disable the button when there is nothing to export (e.g. no analysis yet).
   * The page enables it once an analysis exists.
   */
  disabled?: boolean;
}

/**
 * F-006 export button. On click it asks the CanvasEditor for a CLEAN PNG blob
 * (base image + applied text edits, NO highlight/selection boxes) via the
 * imperative `exportPng()` handle, then triggers a browser download via a
 * temporary object-URL anchor (revoked afterwards). Fully client-side, no
 * network (HARD constraint #3).
 *
 * This closes the MVP loop: upload -> analyze -> edit text -> export.
 */
export default function ExportButton({
  canvasRef,
  disabled = false,
}: ExportButtonProps): React.JSX.Element {
  const [busy, setBusy] = useState(false);

  const handleExport = useCallback(async () => {
    const handle = canvasRef.current;
    if (!handle) return;
    setBusy(true);
    try {
      // exportPng renders a box-free frame, captures it, and restores overlays.
      const blob = await handle.exportPng();
      downloadBlob(blob, defaultExportFilename());
    } finally {
      setBusy(false);
    }
  }, [canvasRef]);

  return (
    <button
      type="button"
      onClick={() => void handleExport()}
      disabled={disabled || busy}
      aria-label="Export edited image as PNG"
    >
      {busy ? "Exporting…" : "Export PNG"}
    </button>
  );
}
