const unstableCache = jest.fn((callback: () => Promise<unknown>) => callback);
const createConnectTransport = jest.fn(() => ({ transport: true }));
const getStockDataRpc = jest.fn();
const createClient = jest.fn(() => ({ getStockData: getStockDataRpc }));
const serverFetchOutsideNextCache = jest.fn();
const fetchEdgeReadJson = jest.fn();

// Retries keep their count but not their real backoff (3.5 s a failing read).
jest.mock("@/lib/retry", () => {
  const actual = jest.requireActual<typeof import("@/lib/retry")>("@/lib/retry");
  return {
    ...actual,
    retryWithBackoff: (fn: () => Promise<unknown>, options?: import("@/lib/retry").RetryOptions) =>
      actual.retryWithBackoff(fn, { ...options, initialDelayMs: 0, maxDelayMs: 0 }),
  };
});
jest.mock("next/cache", () => ({
  unstable_cache: (...args: unknown[]) => unstableCache(...args),
}));
jest.mock("@connectrpc/connect-web", () => ({
  createConnectTransport: (...args: unknown[]) =>
    createConnectTransport(...args),
}));
jest.mock("@connectrpc/connect", () => ({
  createClient: (...args: unknown[]) => createClient(...args),
}));
jest.mock("../config", () => ({
  SHORTS_API_URL: "https://shorts.test",
  serverFetchOutsideNextCache: (...args: unknown[]) =>
    serverFetchOutsideNextCache(...args),
}));
jest.mock("../edgeRead", () => ({
  fetchEdgeReadJson: (...args: unknown[]) => fetchEdgeReadJson(...args),
}));

import {
  getDailyShortSeries,
  reportDate,
  toDailyPoints,
} from "../getDailyShortSeries";
import { getLatestShortDate } from "../getLatestShortDate";

const seconds = (iso: string) => BigInt(Date.parse(iso) / 1000);

describe("getDailyShortSeries", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("asks the API for every report, not the weekly means", async () => {
    getStockDataRpc.mockResolvedValue({ points: [] });

    await getDailyShortSeries("wbt");

    expect(getStockDataRpc).toHaveBeenCalledWith({
      productCode: "WBT",
      period: "max",
      fullResolution: true,
    });
    // The edge read forwards only `period` and would serve weekly buckets.
    expect(fetchEdgeReadJson).not.toHaveBeenCalled();
    expect(unstableCache).toHaveBeenCalledWith(
      expect.any(Function),
      ["stock-daily-short-series-v3", "WBT"],
      expect.objectContaining({
        tags: expect.arrayContaining(["shorts-data"]) as unknown,
      }),
    );
  });

  it("reduces points to dated percentages, sorted, one per date", async () => {
    getStockDataRpc.mockResolvedValue({
      points: [
        { timestamp: { seconds: seconds("2024-02-02T00:00:00Z"), nanos: 0 }, shortPosition: 8.7 },
        { timestamp: { seconds: seconds("2024-02-01T00:00:00Z"), nanos: 0 }, shortPosition: 8.9 },
        { timestamp: "2024-01-31T00:00:00Z", shortPosition: 8.5 },
        { timestamp: { seconds: seconds("2024-02-02T00:00:00Z"), nanos: 0 }, shortPosition: 8.75 },
        { timestamp: undefined, shortPosition: 1 },
        { timestamp: { seconds: 0n, nanos: 0 }, shortPosition: 1 },
        { timestamp: "2024-02-05T00:00:00Z", shortPosition: Number.NaN },
      ],
    });

    await expect(getDailyShortSeries("WBT")).resolves.toEqual([
      { date: "2024-01-31", pct: 8.5 },
      { date: "2024-02-01", pct: 8.9 },
      { date: "2024-02-02", pct: 8.75 },
    ]);
  });

  it("resolves revised counts before marking any changes in shares on issue", () => {
    expect(toDailyPoints({ points: [
      { timestamp: "2026-11-25", shortPosition: 5, totalProductInIssue: 200 },
      { timestamp: "2026-11-24", shortPosition: 4, totalProductInIssue: 100 },
      { timestamp: "2026-11-25", shortPosition: 4.1, totalProductInIssue: 100 },
    ] })).toEqual([
      { date: "2026-11-24", pct: 4 },
      { date: "2026-11-25", pct: 4.1, totalProductInIssue: 100 },
    ]);
  });

  it("keeps exact counts only on the latest dated observation", async () => {
    getStockDataRpc.mockResolvedValue({
      points: [
        { timestamp: "2026-11-25", shortPosition: 1.34116659, reportedShortPositions: 68_187_356, totalProductInIssue: 5_084_182_410 },
        { timestamp: "2026-11-24", shortPosition: 1.4, reportedShortPositions: 70_000_000, totalProductInIssue: 5_000_000_000 },
      ],
    });
    await expect(getDailyShortSeries("BHP")).resolves.toEqual([
      { date: "2026-11-24", pct: 1.4 },
      { date: "2026-11-25", pct: 1.34116659, basisChanged: true, reportedShortPositions: 68_187_356, totalProductInIssue: 5_084_182_410 },
    ]);
    expect(getStockDataRpc).toHaveBeenCalledTimes(1);
  });

  it.each([
    [0, 0, 5_084_182_410, { totalProductInIssue: 5_084_182_410 }],
    [0, 0, 0, {}],
    [1.34, 0, 5_084_182_410, { totalProductInIssue: 5_084_182_410 }],
    [1.34, undefined, undefined, {}],
    [1.34, Number.MAX_SAFE_INTEGER + 1, -1, {}],
  ])("validates available counts for short interest %s", (pct, reported, issued, counts) => {
    expect(toDailyPoints({
      points: [{ timestamp: "2026-11-25", shortPosition: pct, reportedShortPositions: reported, totalProductInIssue: issued }],
    })).toEqual([{ date: "2026-11-25", pct, ...counts }]);
  });

  it("resolves to an empty series when the API fails", async () => {
    getStockDataRpc.mockRejectedValue(new Error("boom"));
    await expect(getDailyShortSeries("WBT")).resolves.toEqual([]);
  });

  it("dates a report at midnight UTC", () => {
    expect(reportDate({ date: "2026-09-24", pct: 1 }).toISOString()).toBe(
      "2026-09-24T00:00:00.000Z",
    );
    expect(toDailyPoints(undefined)).toEqual([]);
  });
});

describe("getLatestShortDate", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("is the last report's own date, not the Monday its week began", async () => {
    // A Thursday report. The weekly MAX series dated it Monday 21 September.
    getStockDataRpc.mockResolvedValue({
      points: [
        { timestamp: { seconds: seconds("2026-09-18T00:00:00Z"), nanos: 0 }, shortPosition: 3.07 },
        { timestamp: { seconds: seconds("2026-09-24T00:00:00Z"), nanos: 0 }, shortPosition: 3.1 },
      ],
    });
    const latest = await getLatestShortDate("WBT");
    expect(latest?.toISOString().slice(0, 10)).toBe("2026-09-24");
  });

  it("is null without a dated report", async () => {
    getStockDataRpc.mockResolvedValue({ points: [] });
    await expect(getLatestShortDate("WBT")).resolves.toBeNull();
  });
});
