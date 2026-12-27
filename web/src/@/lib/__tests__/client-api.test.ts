/**
 * The browser's stock calls. The transport is stood in for: these are about the
 * requests a window produces, and how a failure reads. A transient failure
 * must reject, so TanStack retries it instead of caching an empty answer.
 */
jest.unmock("@bufbuild/protobuf");
const mockGetStockData = jest.fn();
const mockGetStockPrices = jest.fn();
jest.mock("@connectrpc/connect-web", () => ({
  createConnectTransport: () => ({}),
}));
// Plain functions, not jest.fn: the config resets mocks between tests.
jest.mock("@connectrpc/connect", () => ({
  createClient: () => ({
    getStockData: (req: unknown) => mockGetStockData(req),
    getStockPrices: (req: unknown) => mockGetStockPrices(req),
  }),
}));
jest.mock("~/gen/shorts/v1alpha1/stock_pb", () => ({ StockService: {} }));

// The transport takes `fetch` at call time; jsdom has none, and no request is made.
global.fetch = jest.fn() as unknown as typeof fetch;

import {
  clearClientApiCache,
  fetchStockDataClient,
  fetchStockDataWindowClient,
  fetchStockPricesClient,
} from "../client-api";

/** A Connect error as the transport raises it: a numeric code. */
const connectError = (code: number, message = "boom") =>
  Object.assign(new Error(message), { code });
const NOT_FOUND = 5;
const INVALID_ARGUMENT = 3;
const UNAVAILABLE = 14;
const RATE_LIMITED = 8;

beforeEach(() => {
  clearClientApiCache();
  mockGetStockData.mockReset().mockResolvedValue({ points: [] });
  mockGetStockPrices.mockReset().mockResolvedValue({ points: [] });
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe("fetchStockDataClient (live)", () => {
  it("uses a shared public GET and decodes the chart protobuf including timestamps", async () => {
    jest.mocked(fetch).mockResolvedValueOnce({
      ok: true, status: 200,
      json: async () => ({ productCode: "BHP", points: [{ timestamp: "2026-12-01T00:00:00Z", shortPosition: 1.5 }] }),
    } as Response);
    const series = await fetchStockDataClient("bhp", "1Y");
    expect(fetch).toHaveBeenCalledWith("/edge/v1/stock/BHP/data?period=1y", {
      headers: { Accept: "application/json" }, credentials: "omit",
    });
    expect(series?.points[0]?.timestamp?.seconds).toBe(BigInt(1796083200));
    expect(series?.points[0]?.shortPosition).toBe(1.5);
    expect(mockGetStockData).not.toHaveBeenCalled();
  });

  it("says that a chart did not load, and does not double the origin load on errors", async () => {
    jest.mocked(fetch).mockResolvedValueOnce({ ok: false, status: 429 } as Response);
    const log = jest.spyOn(console, "error").mockImplementation(() => undefined);
    await expect(fetchStockDataClient("BHP", "1m")).rejects.toThrow("HTTP 429");
    expect(mockGetStockData).not.toHaveBeenCalled();
    log.mockRestore();
  });

  it("answers nothing for a stock that the API does not know", async () => {
    jest.mocked(fetch).mockResolvedValueOnce({ ok: false, status: 404 } as Response);
    expect(await fetchStockDataClient("ZZZ", "1m")).toBeUndefined();
  });
});

describe("fetchStockDataWindowClient", () => {
  it("names the window's dates, and keeps the period for the bucketing", async () => {
    await fetchStockDataWindowClient("BHP", "MAX", { to: "2026-10-28" });
    expect(mockGetStockData).toHaveBeenCalledWith({
      productCode: "BHP",
      period: "MAX",
      from: "",
      to: "2026-10-28",
    });
  });

  it("answers an empty series, with no request, for a window that cannot hold a session", async () => {
    const result = await fetchStockDataWindowClient("WBT", "1M", {
      from: "2026-10-04",
      to: "2026-01-05",
    });
    expect(result.points).toEqual([]);
    expect(mockGetStockData).not.toHaveBeenCalled();
  });

  it("accepts a two-character code, the share page's and the bot's rule", async () => {
    await fetchStockDataWindowClient("XY", "1M", { to: "2026-10-28" });
    expect(mockGetStockData).toHaveBeenCalledTimes(1);
  });

  it("refuses a one-character code without a request", async () => {
    const result = await fetchStockDataWindowClient("X", "1M", { to: "2026-10-28" });
    expect(result.points).toEqual([]);
    expect(mockGetStockData).not.toHaveBeenCalled();
  });

  it("answers empty for a stock the API does not know: it answers 200 with no points", async () => {
    // The shorts API answers an unknown stock with an empty success, not an error.
    mockGetStockData.mockResolvedValue({ points: [] });
    const result = await fetchStockDataWindowClient("BHP", "1M", { to: "2026-10-28" });
    expect(result.points).toEqual([]);
  });

  it("rejects on NotFound, which the API also answers for a database error, so the query retries", async () => {
    const error = connectError(NOT_FOUND, "not_found");
    mockGetStockData.mockRejectedValue(error);
    await expect(
      fetchStockDataWindowClient("BHP", "1M", { to: "2026-10-28" }),
    ).rejects.toBe(error);
  });

  it("answers empty for an InvalidArgument, which is permanent", async () => {
    mockGetStockData.mockRejectedValue(connectError(INVALID_ARGUMENT, "invalid_argument"));
    const result = await fetchStockDataWindowClient("BHP", "1M", { to: "2026-10-28" });
    expect(result.points).toEqual([]);
  });

  it.each([
    ["an unavailable upstream", connectError(UNAVAILABLE, "unavailable")],
    ["a rate limit", connectError(RATE_LIMITED, "resource_exhausted")],
    ["a dropped connection", new TypeError("Failed to fetch")],
  ])("rejects on %s, so the query retries", async (_label, error) => {
    mockGetStockData.mockRejectedValue(error);
    await expect(
      fetchStockDataWindowClient("BHP", "1M", { to: "2026-10-28" }),
    ).rejects.toBe(error);
  });
});

describe("fetchStockPricesClient", () => {
  it("asks for the window's dates and maps each session to the historical shape", async () => {
    mockGetStockPrices.mockResolvedValue({
      points: [
        {
          date: "2026-11-03",
          open: 10,
          high: 11,
          low: 9.5,
          close: 10.5,
          adjustedClose: 10.4,
          volume: BigInt(1234567),
        },
      ],
    });
    const rows = await fetchStockPricesClient("BHP", { from: "2026-08-04", to: "2026-11-03" });
    expect(mockGetStockPrices).toHaveBeenCalledWith({
      productCode: "BHP",
      from: "2026-08-04",
      to: "2026-11-03",
    });
    expect(rows).toEqual([
      {
        date: "2026-11-03",
        open: 10,
        high: 11,
        low: 9.5,
        close: 10.5,
        volume: 1234567,
        adjustedClose: 10.4,
      },
    ]);
  });

  it("leaves an open start open: a max window has no start", async () => {
    await fetchStockPricesClient("BHP", { to: "2026-11-03" });
    expect(mockGetStockPrices).toHaveBeenCalledWith({
      productCode: "BHP",
      from: "",
      to: "2026-11-03",
    });
  });

  it("answers [] for a window that cannot hold a session, with no request", async () => {
    expect(
      await fetchStockPricesClient("BHP", { from: "2026-11-05", to: "2026-11-03" }),
    ).toEqual([]);
    expect(mockGetStockPrices).not.toHaveBeenCalled();
  });

  it("answers [] for an invalid argument, which is permanent", async () => {
    mockGetStockPrices.mockRejectedValueOnce(connectError(INVALID_ARGUMENT, "invalid_argument"));
    expect(await fetchStockPricesClient("BHP", { to: "2026-11-03" })).toEqual([]);
  });

  it("rejects on NotFound, so the query retries rather than caching an empty series", async () => {
    const error = connectError(NOT_FOUND, "not_found");
    mockGetStockPrices.mockRejectedValue(error);
    await expect(fetchStockPricesClient("BHP", { to: "2026-11-03" })).rejects.toBe(error);
  });

  it("drops a session whose close is NULL (0): it has no price to plot", async () => {
    mockGetStockPrices.mockResolvedValue({
      points: [
        { date: "2026-11-02", open: 1, high: 1, low: 1, close: 0, adjustedClose: 0, volume: BigInt(0) },
        { date: "2026-11-03", open: 1, high: 1, low: 1, close: 10.5, adjustedClose: 10.4, volume: BigInt(7) },
      ],
    });
    const rows = await fetchStockPricesClient("BHP", { to: "2026-11-03" });
    expect(rows.map((r) => r.date)).toEqual(["2026-11-03"]);
    expect(rows.every((r) => r.close > 0)).toBe(true);
  });

  it("rejects on a transient failure: an empty answer is never returned for it", async () => {
    const error = connectError(UNAVAILABLE, "unavailable");
    mockGetStockPrices.mockRejectedValue(error);
    await expect(fetchStockPricesClient("BHP", { to: "2026-11-03" })).rejects.toBe(error);
  });

  it("accepts a two-character code, and refuses a seven-character one without a request", async () => {
    await fetchStockPricesClient("XY", { to: "2026-11-03" });
    expect(mockGetStockPrices).toHaveBeenCalledTimes(1);
    expect(await fetchStockPricesClient("ABCDEFG", { to: "2026-11-03" })).toEqual([]);
    expect(mockGetStockPrices).toHaveBeenCalledTimes(1);
  });
});
