import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { EconomyLines, HousingLines } from "../places/series-lines";

/** The reads answer undefined when they fail. The chart then said that there was no data. */
const mockHousing = jest.fn();
const mockEconomy = jest.fn();
jest.mock("~/app/actions/client/getHousingClient", () => ({ getHousePriceSeriesClient: () => mockHousing() as unknown }));
jest.mock("~/app/actions/client/getEconomyClient", () => ({ getEconomicSeriesClient: () => mockEconomy() as unknown }));

const show = (chart: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      {chart}
    </QueryClientProvider>,
  );
const prices = <HousingLines regionCode="1GSYD" series={[{ measure: "median", label: "Median" }]} label="Prices" format="currency" />;
const rate = <EconomyLines series={[{ key: "cash", label: "Cash rate" }]} label="Cash rate" format="percent" />;

test("a chart whose figures did not load says so", async () => {
  mockHousing.mockResolvedValue(undefined);
  mockEconomy.mockResolvedValue(undefined);
  show(<>{prices}{rate}</>);
  await waitFor(() => expect(screen.getAllByText(/did not load/)).toHaveLength(2));
});

test("a series with nothing in it is not a failure", async () => {
  mockHousing.mockResolvedValue({ points: [] });
  mockEconomy.mockResolvedValue({ series: [] });
  show(<>{prices}{rate}</>);
  await waitFor(() => expect(screen.getAllByText("No data available")).toHaveLength(2));
});
