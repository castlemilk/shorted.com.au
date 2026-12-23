import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";

import { ShortTreemapCard } from "../short-treemap-card";
import {
  SAMPLE_TREEMAP_AS_AT,
  SAMPLE_TREEMAP_FROM,
  SAMPLE_TREEMAP_GROUPS_1M,
  SAMPLE_TREEMAP_GROUPS_3M,
} from "../__fixtures__/treemap-groups";

// jsdom has no layout, so the measured box reports a desk-sized width.
jest.mock("~/@/components/charts/parent-size", () => ({
  ParentSize: ({ children }: { children: (size: { width: number; height: number }) => ReactNode }) =>
    children({ width: 1200, height: 520 }),
}));

const PERIODS = [
  { period: { key: "1m", label: "1M" }, groups: SAMPLE_TREEMAP_GROUPS_1M, from: SAMPLE_TREEMAP_FROM["1m"], to: SAMPLE_TREEMAP_AS_AT },
  { period: { key: "3m", label: "3M" }, groups: SAMPLE_TREEMAP_GROUPS_3M, from: SAMPLE_TREEMAP_FROM["3m"], to: SAMPLE_TREEMAP_AS_AT },
];

describe("ShortTreemapCard", () => {
  it("links every tile to its stock, colours by the direction rule, and follows the period and colour switches", () => {
    render(<ShortTreemapCard title="Short interest by industry" periods={PERIODS} defaultPeriod="3m" />);

    const map = screen.getByRole("list", { name: /Short interest by industry: tiles sized by short interest/ });
    const wtc = within(map).getByRole("link", { name: /^WTC, WiseTech Global/ });
    expect(wtc).toHaveAttribute("href", "/shorts/WTC");
    expect(wtc).toHaveAccessibleName("WTC, WiseTech Global, 15.20% short on 11 Dec 2026, up 5.70 pp since 11 Sep");
    // A rise in short interest is on the loss ramp; a fall on the gain ramp; no figure is hatched; 0.00 is flat.
    expect(wtc).toHaveAttribute("data-step", "rise");
    expect(within(map).getByRole("link", { name: /^DMP,/ })).toHaveAttribute("data-step", "fall");
    expect(within(map).getByRole("link", { name: /^ZIP,/ })).toHaveAttribute("data-step", "none");
    expect(within(map).getByRole("link", { name: /^ZIP,/ })).toHaveAccessibleName(/no comparable change \(Share consolidation, 1 Dec\)/);
    expect(within(map).getByRole("link", { name: /^ILU,/ })).toHaveAttribute("data-step", "flat");
    expect(within(map).getByRole("link", { name: "Materials" })).toHaveAttribute("href", "/industry/materials");
    expect(screen.getByText(/between 11 Sep and 11 Dec 2026/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "1M" }));
    expect(screen.getByRole("link", { name: /^WTC,/ })).toHaveAccessibleName(/up 4\.65 pp since 11 Nov$/);
    expect(screen.getByText(/between 11 Nov and 11 Dec 2026/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: "Level" }));
    expect(screen.getByRole("link", { name: /^WTC,/ })).toHaveAttribute("data-step", "level-4");
    expect(screen.queryByText(/Hatched tiles/)).not.toBeInTheDocument();

    // Focus shows the figures beside the tile; Escape puts them away.
    fireEvent.focus(screen.getByRole("link", { name: /^ZIP,/ }));
    expect(screen.getByText("Zip Co")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByText("Zip Co")).not.toBeInTheDocument();
  });
});
