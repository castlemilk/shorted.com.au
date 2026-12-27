/**
 * @jest-environment jsdom
 */
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { calculateMovers } from "~/@/lib/shorts-calculations";
import type { TimeSeriesData } from "~/gen/stocks/v1alpha1/stocks_pb";
import { TopShortsClient } from "../top-shorts-client";

jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("~/app/actions/client/getTopShorts", () => ({ getTopShortsDataClient: jest.fn() }));
jest.mock("~/@/components/layouts/dashboard-layout", () => ({
  DashboardLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

const stock = (productCode: string, from: number, to: number) =>
  ({
    productCode,
    name: productCode,
    latestShortPosition: to,
    points: [from, to].map((shortPosition, i) => ({ shortPosition, timestamp: { seconds: BigInt(i + 1), nanos: 0 } })),
  }) as unknown as TimeSeriesData;

// The list was in order of change: on 27 December it began with LTR at 13.60%, had LYC at 17.07%
// fourth, and left out LOT, the second most shorted, whose position had fallen.
test("lists the most shorted first, and calls a fall a decrease", () => {
  render(
    <TopShortsClient
      initialPeriod="3m"
      initialMoversData={calculateMovers([stock("LTR", 10.41, 13.6), stock("LYC", 10.24, 17.07), stock("LOT", 17.3, 16.99)])}
    />,
  );
  expect(screen.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["LYC", "LOT", "LTR"]);
  expect(screen.getAllByText("Short Position Increase")).toHaveLength(2);
  expect(screen.getByText("Short Position Decrease").nextElementSibling).toHaveTextContent("-0.31%");
});
