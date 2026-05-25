"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Analysis } from "@/lib/types";

/**
 * Async status of an analyze request.
 * - `idle`    : no request started yet (or after a cancel/reset)
 * - `loading` : the multipart POST is in flight (~15s latency, guidance §7)
 * - `success` : a schema-valid Analysis has been received
 * - `error`   : the request failed (CLI failure, timeout, or network)
 */
export type AnalyzeStatus = "idle" | "loading" | "success" | "error";

/** Public surface of the {@link useAnalyze} hook. */
export interface UseAnalyzeResult {
  /** The latest successful analysis, or `null` until one arrives. */
  analysis: Analysis | null;
  /** Current request status. `loading` is observable for the spinner UI. */
  status: AnalyzeStatus;
  /** Convenience boolean derived from `status === "loading"`. */
  loading: boolean;
  /** Human-readable error message when `status === "error"`, else `null`. */
  error: string | null;
  /**
   * Start (or restart) an analyze request for `file`. POSTs a multipart
   * `image` field to `/api/analyze` (the only AI ingress, HARD constraint #1).
   * A prior in-flight request is aborted first. `run` is an alias.
   */
  analyze: (file: File) => Promise<void>;
  /** Alias of {@link analyze} (matches task JSON `{run}` contract). */
  run: (file: File) => Promise<void>;
  /** Abort the in-flight request and return to `idle`. */
  cancel: () => void;
}

/** Endpoint for the backend analyze Route Handler (IMPL-004). */
const ANALYZE_ENDPOINT = "/api/analyze";

/**
 * React hook that uploads an image File to `POST /api/analyze` and exposes the
 * resulting `Analysis` together with an observable async status and an
 * abortable request. The frontend MUST talk only to this backend route and
 * never to the Claude CLI directly (planning-notes HARD constraint #1).
 */
export function useAnalyze(): UseAnalyzeResult {
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [status, setStatus] = useState<AnalyzeStatus>("idle");
  const [error, setError] = useState<string | null>(null);

  // The AbortController for the current request, so cancel()/a new run() can
  // abort it. Held in a ref so it does not trigger re-renders.
  const controllerRef = useRef<AbortController | null>(null);

  const abortInflight = useCallback(() => {
    if (controllerRef.current) {
      controllerRef.current.abort();
      controllerRef.current = null;
    }
  }, []);

  // Abort any in-flight request if the component unmounts.
  useEffect(() => {
    return () => {
      abortInflight();
    };
  }, [abortInflight]);

  const cancel = useCallback(() => {
    abortInflight();
    setStatus((prev) => (prev === "loading" ? "idle" : prev));
  }, [abortInflight]);

  const analyze = useCallback(
    async (file: File): Promise<void> => {
      // Abort any previous request before starting a new one.
      abortInflight();

      const controller = new AbortController();
      controllerRef.current = controller;

      setStatus("loading");
      setError(null);

      try {
        const formData = new FormData();
        formData.append("image", file);

        const res = await fetch(ANALYZE_ENDPOINT, {
          method: "POST",
          body: formData,
          signal: controller.signal,
        });

        if (!res.ok) {
          let message = `Analyze failed (HTTP ${res.status}).`;
          try {
            const body: unknown = await res.json();
            if (
              body &&
              typeof body === "object" &&
              "error" in body &&
              typeof (body as { error: unknown }).error === "string"
            ) {
              message = (body as { error: string }).error;
            }
          } catch {
            // Non-JSON error body: keep the status-based message.
          }
          throw new Error(message);
        }

        const data = (await res.json()) as Analysis;

        // Ignore the result if this request was superseded/aborted.
        if (controller.signal.aborted) return;

        setAnalysis(data);
        setStatus("success");
      } catch (err) {
        // A deliberate abort is not an error state.
        if (controller.signal.aborted || isAbortError(err)) {
          return;
        }
        setError(err instanceof Error ? err.message : "Analysis failed.");
        setStatus("error");
      } finally {
        // Only clear the ref if it still points at this controller (a newer
        // run() may have replaced it already).
        if (controllerRef.current === controller) {
          controllerRef.current = null;
        }
      }
    },
    [abortInflight],
  );

  return {
    analysis,
    status,
    loading: status === "loading",
    error,
    analyze,
    run: analyze,
    cancel,
  };
}

/** True for a DOMException raised by AbortController.abort(). */
function isAbortError(err: unknown): boolean {
  return (
    err instanceof DOMException &&
    err.name === "AbortError"
  ) ||
    (err instanceof Error && err.name === "AbortError");
}
