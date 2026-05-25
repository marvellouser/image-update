"use client";

import { useCallback } from "react";
import type { Analysis } from "@/lib/types";
import type { Selection } from "@/components/CanvasEditor";

/**
 * F-007 analysis-panel. A client-only sidebar that lists the analysis summary
 * plus every detected text block and region as selectable list items.
 *
 * Selection is two-way linked with the Canvas through the single
 * source-of-truth in `app/page.tsx`: clicking an item calls `onSelect` (driving
 * the shared selection, which the Canvas reflects as a highlighted box), and
 * the `selected` prop highlights the matching item when the user clicks on the
 * Canvas. The panel owns no selection state.
 */
export interface AnalysisPanelProps {
  /** The analysis to display (summary + texts + regions). */
  analysis: Analysis;
  /** Currently selected box (owned by the page), or `null` for none. */
  selected: Selection | null;
  /**
   * Requests a selection change when a list item is clicked, or `null` is never
   * emitted here (clearing happens on the Canvas).
   */
  onSelect: (next: Selection) => void;
}

/** Active-item styling, used to mark the item matching the shared selection. */
const ACTIVE_STYLE = {
  background: "#fef3c7", // amber-100, matches the Canvas SELECTED_STROKE family
  fontWeight: 600,
} as const;

const ITEM_STYLE = {
  display: "block",
  width: "100%",
  textAlign: "left" as const,
  padding: "0.375rem 0.5rem",
  border: "1px solid #e2e8f0",
  borderRadius: 4,
  marginBottom: "0.25rem",
  cursor: "pointer",
  background: "#ffffff",
};

export default function AnalysisPanel({
  analysis,
  selected,
  onSelect,
}: AnalysisPanelProps) {
  const select = useCallback(
    (kind: "text" | "region", index: number) => {
      onSelect({ kind, index });
    },
    [onSelect],
  );

  return (
    <section
      aria-label="Analysis"
      data-testid="analysis-panel"
      style={{ minWidth: 220, maxWidth: 320 }}
    >
      <h2>Analysis</h2>
      <p data-testid="analysis-summary">{analysis.summary}</p>

      <h3>Texts</h3>
      <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {analysis.texts.map((t, i) => {
          const isSel = selected?.kind === "text" && selected.index === i;
          const label = t.description ?? t.content;
          return (
            <li key={`text-${i}`}>
              <button
                type="button"
                data-testid={`analysis-item-text-${i}`}
                data-active={isSel}
                aria-pressed={isSel}
                onClick={() => select("text", i)}
                style={isSel ? { ...ITEM_STYLE, ...ACTIVE_STYLE } : ITEM_STYLE}
              >
                {label}
              </button>
            </li>
          );
        })}
      </ul>

      <h3>Regions</h3>
      <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {analysis.regions.map((r, i) => {
          const isSel = selected?.kind === "region" && selected.index === i;
          return (
            <li key={`region-${i}`}>
              <button
                type="button"
                data-testid={`analysis-item-region-${i}`}
                data-active={isSel}
                aria-pressed={isSel}
                onClick={() => select("region", i)}
                style={isSel ? { ...ITEM_STYLE, ...ACTIVE_STYLE } : ITEM_STYLE}
              >
                {r.description}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
