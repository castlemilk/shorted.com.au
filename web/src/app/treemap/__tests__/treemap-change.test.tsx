import { render, screen } from "@testing-library/react";
import { TreemapTooltip } from "~/@/components/widgets/treemap-tooltip";
import { CHANGE_MEASURE, industryTree } from "../treemap-tree";

jest.mock("~/app/actions/client/getTooltipData", () => ({
  getTooltipDataClient: jest.fn().mockResolvedValue({ stockDetails: null, timeSeriesData: null }),
}));

/** The map of changes called a change of 47,667,766.7% the stock's short interest. */
describe("the industry map when it shows changes", () => {
  it("names the figure on a stock's card", async () => {
    const at = { x: 0, y: 0, containerWidth: 1, containerHeight: 1, containerX: 0, containerY: 0 };
    render(
      <TreemapTooltip productCode="FMG" shortPosition={50} measure={CHANGE_MEASURE} industry="Materials" {...at} />,
    );
    expect(await screen.findByText(CHANGE_MEASURE)).toBeInTheDocument();
    expect(screen.queryByText("Short Position")).not.toBeInTheDocument();
  });

  it("gives a fall no area", () => {
    const boxes = industryTree(["Materials"], [
      { productCode: "FMG", industry: "Materials", shortPosition: 50 },
      { productCode: "DWN", industry: "Materials", shortPosition: -50 },
    ]);
    expect(boxes.find(({ id }) => id === "DWN")?.size).toBe(0);
  });
});
