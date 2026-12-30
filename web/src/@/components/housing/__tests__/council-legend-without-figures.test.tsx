import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { CouncilLevelMap } from "../council-level-map";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("../choropleth-map", () => ({
  ChoroplethMap: ({ legend }: { legend: ReactNode }) => <div>{legend}</div>,
}));

const topology = { type: "Topology", objects: { sal: { type: "GeometryCollection", geometries: [] } }, arcs: [] };

it("draws no scale while there is no council with a figure", () => {
  render(
    <CouncilLevelMap
      stateCode="VIC"
      topology={topology as never}
      objectName="sal"
      lgaBySal={new Map()}
      councils={[]}
      metricKey="house_median"
    />,
  );
  expect(screen.queryByText(/\$[01]/)).toBeNull();
  // What the colours stand for is still told.
  expect(screen.getByText(/Council shapes join/)).toBeInTheDocument();
});
