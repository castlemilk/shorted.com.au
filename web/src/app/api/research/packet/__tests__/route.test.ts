/** @jest-environment node */
import { NextRequest } from "next/server";

const mockGetStock = jest.fn();
const mockGetChartShorts = jest.fn();
const mockGetChartPrices = jest.fn();

jest.mock("~/app/actions/getStock", () => ({
  getStock: (...args: unknown[]) => mockGetStock(...args),
}));

jest.mock("~/app/chart/[code]/image/chart-data", () => ({
  getChartShorts: (...args: unknown[]) => mockGetChartShorts(...args),
  getChartPrices: (...args: unknown[]) => mockGetChartPrices(...args),
  withTimeout: <T>(promise: Promise<T>) => promise,
}));

import { GET } from "../route";

describe("GET /api/research/packet", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetStock.mockResolvedValue({ name: "BHP Group Limited" });
    mockGetChartShorts.mockResolvedValue([
      { t: Date.UTC(2026, 9, 26), v: 5.1 },
      { t: Date.UTC(2026, 9, 28), v: 5.4 },
    ]);
    mockGetChartPrices.mockResolvedValue([
      { t: Date.UTC(2026, 9, 26), v: 42.0 },
      { t: Date.UTC(2026, 9, 28), v: 41.2 },
    ]);
  });

  it("rejects invalid ASX stock codes with 400 and no-store", async () => {
    const req = new NextRequest(
      "https://shorted.com.au/api/research/packet?code=invalid-code!",
    );
    const res = await GET(req);
    expect(res.status).toBe(400);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("returns a cacheable JSON manifest with packet ID headers for settled anchors", async () => {
    const req = new NextRequest(
      "https://shorted.com.au/api/research/packet?code=BHP&view=combined&period=6m&asof=2026-10-30&shorts=2026-10-28&note=Test+note&format=json",
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("x-shorted-packet-id")).toMatch(/^pkt_v1_/);
    expect(res.headers.get("x-shorted-packet-status")).toBe("complete");
    expect(res.headers.get("cache-control")).toContain("s-maxage=86400");

    const body = (await res.json()) as {
      entity: { stockCode: string };
      snapshot: { mode: string };
      annotation: { note: string | null };
      completeness: { complete: boolean };
    };
    expect(body.entity.stockCode).toBe("BHP");
    expect(body.snapshot.mode).toBe("pinned");
    expect(body.annotation.note).toBe("Test note");
    expect(body.completeness.complete).toBe(true);
  });

  it("returns CSV download attachment and never caches empty responses", async () => {
    mockGetChartShorts.mockResolvedValue([]);
    mockGetChartPrices.mockResolvedValue([]);

    const req = new NextRequest(
      "https://shorted.com.au/api/research/packet?code=BHP&view=short&period=1m&format=csv",
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    expect(res.headers.get("content-disposition")).toContain(
      'filename="shorted-BHP-short-1m-live.csv"',
    );
    expect(res.headers.get("x-shorted-packet-status")).toBe("empty");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("returns Markdown brief when format=markdown", async () => {
    const req = new NextRequest(
      "https://shorted.com.au/api/research/packet?code=BHP&view=combined&period=6m&format=markdown&download=1",
    );
    const res = await GET(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/markdown");
    expect(res.headers.get("content-disposition")).toContain(".md");
    const text = await res.text();
    expect(text).toContain("BHP");
    expect(text).toContain("## Provenance & Timestamps");
  });
});
