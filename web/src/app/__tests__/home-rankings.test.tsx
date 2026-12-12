import { render, screen, within } from "@testing-library/react";
import { getCached, setCached } from "~/@/lib/kv-cache";
import { getTopShortsSummary } from "../actions/getTopShorts";
import { homeRankings, type RankingRow } from "../actions/homeRankings";
import { MoreRankings, TopShortsFallback } from "../top-shorts-fallback";
import type { TimeSeriesData } from "~/gen/stocks/v1alpha1/stocks_pb";

jest.mock("~/@/lib/kv-cache", () => ({ getCached: jest.fn(), setCached: jest.fn() }));
jest.mock("../actions/getTopShorts", () => ({ getTopShortsSummary: jest.fn() }));
jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children }: { href: string; children: React.ReactNode }) => (
    <a href={href}>{children}</a>
  ),
}));

const date = new Date("2026-12-07T00:00:00Z");
const rows = Array.from({ length: 10 }, (_, index) => ({
  productCode: "A" + (10 + index),
  name: "Company " + index,
  latestShortPosition: 11.25 - index,
  points: [{ timestamp: date.toISOString() }],
})) as unknown as TimeSeriesData[];

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(Date, "now").mockReturnValue(date.getTime() + 4 * 86400000);
  (getCached as jest.Mock).mockResolvedValue(null);
  (setCached as jest.Mock).mockResolvedValue(true);
});
afterEach(() => jest.restoreAllMocks());

it("renders dated stock links as a native disclosure even without client charts", async () => {
  const rankings = await homeRankings(rows.slice(0, 2), date);
  const { container } = render(<TopShortsFallback rankings={rankings} />);
  const control = screen.getByText("View rankings as a table");
  expect(control.tagName).toBe("SUMMARY");
  expect(container.querySelector("details")).not.toHaveAttribute("open");
  control.click();
  const table = screen.getByRole("table");
  expect(table).toHaveTextContent("7 December 2026");
  expect(within(table).getByRole("link", { name: "A10" })).toHaveAttribute("href", "/shorts/A10");
  expect(table).toHaveTextContent("11.25%");
  expect(getTopShortsSummary).not.toHaveBeenCalled();
});

it("only writes a complete dated ranking and labels recovery without renewing it", async () => {
  const good = await homeRankings(rows, date);
  expect(good?.lastGood).toBe(false);
  expect(setCached).toHaveBeenCalledTimes(1);
  (getCached as jest.Mock).mockResolvedValue({
    positionDate: good!.positionDate,
    rows: good!.rows,
  });
  const recovered = await homeRankings(undefined, null);
  render(<TopShortsFallback rankings={recovered} />);
  expect(screen.getByText(/last available report/)).toBeInTheDocument();
  expect(screen.getByText("7 December 2026")).toBeInTheDocument();
  expect(setCached).toHaveBeenCalledTimes(1);
  expect(getTopShortsSummary).not.toHaveBeenCalled();
});

it("rejects undated, mixed, malformed and empty results without writing a zero", async () => {
  (getCached as jest.Mock).mockRejectedValue(new Error("offline"));
  expect(await homeRankings(rows, null)).toBeNull();
  expect(await homeRankings([{ ...rows[0]!, points: [] }], date)).toBeNull();
  expect(await homeRankings([{ ...rows[0]!, latestShortPosition: NaN }], date)).toBeNull();
  const rankings = await homeRankings([], date);
  const { container } = render(<TopShortsFallback rankings={rankings} />);
  expect(screen.getByRole("link", { name: "Try again" })).toHaveAttribute("href", "/");
  expect(container).not.toHaveTextContent("0.00%");
  expect(setCached).not.toHaveBeenCalled();
});

it("omits an unavailable or conflicting summary and never repeats the first ten", async () => {
  const tail = { productCode: "XYZ", name: "Example", latestShortPosition: 0.001 };
  const read = getTopShortsSummary as jest.Mock;
  const first: RankingRow[] = rows;
  read
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce({ timeSeries: [tail, ...rows] })
    .mockResolvedValueOnce({ timeSeries: [...rows, tail] });
  expect(await MoreRankings({ first })).toBeNull();
  expect(await MoreRankings({ first })).toBeNull();
  const { container } = render(<table>{await MoreRankings({ first })}</table>);
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(container).toHaveTextContent("11XYZ");
  expect(container).toHaveTextContent("<0.01%");
});
