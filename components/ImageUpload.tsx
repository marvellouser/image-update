"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";

/** Natural pixel dimensions of a decoded image. */
export interface ImageDims {
  width: number;
  height: number;
}

export interface ImageUploadProps {
  /**
   * Called when a valid single image has been selected (via drop or picker).
   * Receives the source `File`, a freshly created object URL for preview, and
   * the decoded natural dimensions. The parent owns the selection state; this
   * component only revokes object URLs it created itself.
   */
  onSelect: (file: File, objectUrl: string, dims: ImageDims) => void;
  /** Max accepted size in bytes. Defaults to 20 MB. */
  maxBytes?: number;
}

const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;

/**
 * F-001 image-upload. A client-only component that accepts exactly one image
 * via drag-and-drop or a hidden file picker, validates MIME/size, shows an
 * in-memory object-URL preview, and emits the selection upward via `onSelect`.
 *
 * Non-Goal (guidance §3): batch / multi-image. When multiple files are
 * dropped or selected, only the first is considered.
 */
export default function ImageUpload({
  onSelect,
  maxBytes = DEFAULT_MAX_BYTES,
}: ImageUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // Track the currently-held object URL so we can revoke it on replace/unmount
  // and avoid leaking blob: URLs.
  const previewUrlRef = useRef<string | null>(null);
  useEffect(() => {
    previewUrlRef.current = previewUrl;
  }, [previewUrl]);
  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const decodeDims = useCallback((url: string): Promise<ImageDims> => {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
      };
      img.onerror = () => {
        // jsdom / decode failures: fall back to zeroes rather than reject so
        // the happy path still emits onSelect.
        resolve({ width: 0, height: 0 });
      };
      img.src = url;
    });
  }, []);

  const handleFiles = useCallback(
    async (files: FileList | File[] | null) => {
      const list = files ? Array.from(files) : [];
      if (list.length === 0) {
        return;
      }

      // Single-image enforcement: only the first file is considered.
      const file = list[0];

      if (!file.type.startsWith("image/")) {
        setError(`Not an image: "${file.name}". Please choose an image file.`);
        return;
      }
      if (file.size > maxBytes) {
        const mb = Math.round(maxBytes / (1024 * 1024));
        setError(`Image is too large (max ${mb} MB).`);
        return;
      }

      // Replace any previous preview URL to avoid leaks.
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }

      const objectUrl = URL.createObjectURL(file);
      setError(null);
      setPreviewUrl(objectUrl);

      const dims = await decodeDims(objectUrl);
      onSelect(file, objectUrl, dims);
    },
    [decodeDims, maxBytes, onSelect],
  );

  const onInputChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      void handleFiles(e.target.files);
      // Reset so selecting the same file again still fires a change event.
      e.target.value = "";
    },
    [handleFiles],
  );

  const onDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setDragActive(false);
      void handleFiles(e.dataTransfer?.files ?? null);
    },
    [handleFiles],
  );

  const onDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(true);
  }, []);

  const onDragLeave = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
  }, []);

  const openPicker = useCallback(() => {
    inputRef.current?.click();
  }, []);

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openPicker();
      }
    },
    [openPicker],
  );

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        aria-label="Upload an image: drag and drop here, or activate to choose a file"
        data-drag-active={dragActive}
        onClick={openPicker}
        onKeyDown={onKeyDown}
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
        style={{
          border: dragActive ? "2px solid #2563eb" : "2px dashed #cbd5e1",
          borderRadius: 8,
          padding: "2rem",
          textAlign: "center",
          cursor: "pointer",
          background: dragActive ? "#eff6ff" : "#ffffff",
        }}
      >
        <p style={{ margin: 0 }}>
          Drag &amp; drop an image here, or click to choose a file.
        </p>
        <input
          ref={inputRef}
          id={inputId}
          type="file"
          accept="image/*"
          data-testid="image-input"
          onChange={onInputChange}
          style={{ display: "none" }}
        />
      </div>

      {error && (
        <p role="alert" style={{ color: "#b91c1c", marginTop: "0.75rem" }}>
          {error}
        </p>
      )}

      {previewUrl && (
        <div style={{ marginTop: "1rem" }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={previewUrl}
            alt="Selected image preview"
            style={{ maxWidth: "100%", height: "auto", display: "block" }}
          />
        </div>
      )}
    </div>
  );
}
