import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Analysis } from "@/lib/types";
import type { Selection } from "@/components/CanvasEditor";
import AnalysisPanel from "./AnalysisPanel";

// Fixture analysis: 2 text blocks + 2 regions = 4 selectable items.
const ANALYSIS: Analysis = {
  width: 800,
  height: 600,
  texts: [
    {
      content: "Title",
      bbox: { x: 10, y: 20, w: 100, h: 40 },
      approx_font_px: 32,
      color_hex: "#111111",
      align: "left",
      description: "main title",
    },
    {
      content: "Subtitle text body",
      bbox: { x: 10, y: 80, w: 120, h: 30 },
      approx_font_px: 18,
      color_hex: "#333333",
      align: "left",
    },
  ],
  regions: [
    { bbox: { x: 400, y: 300, w: 150, h: 150 }, description: "hero photo" },
    { bbox: { x: 0, y: 0, w: 50, h: 50 }, description: "logo mark" },
  ],
  summary: "A test image with title, subtitle, and two regions.",
};

const ITEM_COUNT = ANALYSIS.texts.length + ANALYSIS.regions.length; // 4

describe("AnalysisPanel", () => {
  it("renders the summary plus one item per text and region (N+M)", () => {
    render(
      <AnalysisPanel
        analysis={ANALYSIS}
        selected={null}
        onSelect={vi.fn()}
      />,
    );

    // Summary text shown.
    expect(screen.getByTestId("analysis-summary")).toHaveTextContent(
      ANALYSIS.summary,
    );

    // Exactly texts.length + regions.length selectable items rendered.
    const items = screen.getAllByRole("button");
    expect(items).toHaveLength(ITEM_COUNT);

    // Each text item is labelled by its description (falling back to content)
    // and each region by its description.
    expect(screen.getByTestId("analysis-item-text-0")).toHaveTextContent(
      "main title",
    );
    expect(screen.getByTestId("analysis-item-text-1")).toHaveTextContent(
      "Subtitle text body",
    );
    expect(screen.getByTestId("analysis-item-region-0")).toHaveTextContent(
      "hero photo",
    );
    expect(screen.getByTestId("analysis-item-region-1")).toHaveTextContent(
      "logo mark",
    );
  });

  it("fires onSelect with the matching kind/index when a text item is clicked", () => {
    const onSelect = vi.fn<(s: Selection) => void>();
    render(
      <AnalysisPanel
        analysis={ANALYSIS}
        selected={null}
        onSelect={onSelect}
      />,
    );

    fireEvent.click(screen.getByTestId("analysis-item-text-1"));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith({ kind: "text", index: 1 });
  });

  it("fires onSelect with the matching kind/index when a region item is clicked", () => {
    const onSelect = vi.fn<(s: Selection) => void>();
    render(
      <AnalysisPanel
        analysis={ANALYSIS}
        selected={null}
        onSelect={onSelect}
      />,
    );

    fireEvent.click(screen.getByTestId("analysis-item-region-0"));
    expect(onSelect).toHaveBeenCalledWith({ kind: "region", index: 0 });
  });

  it("marks the item matching the shared selection as active (two-way linked)", () => {
    // Selection driven from outside (e.g. a Canvas click) highlights the item.
    render(
      <AnalysisPanel
        analysis={ANALYSIS}
        selected={{ kind: "region", index: 1 }}
        onSelect={vi.fn()}
      />,
    );

    const active = screen.getByTestId("analysis-item-region-1");
    expect(active).toHaveAttribute("data-active", "true");
    expect(active).toHaveAttribute("aria-pressed", "true");

    // Non-selected items are not active.
    expect(screen.getByTestId("analysis-item-text-0")).toHaveAttribute(
      "data-active",
      "false",
    );
    expect(screen.getByTestId("analysis-item-region-0")).toHaveAttribute(
      "data-active",
      "false",
    );
  });
});
