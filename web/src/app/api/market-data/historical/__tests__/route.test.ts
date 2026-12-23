/**
 * Integration tests for /api/market-data/historical route
 * Tests the market data historical prices proxy endpoint
 */

import { GET, POST } from "../route";
import { NextRequest } from "next/server";
import {
  mockHistoricalPrices,
  mockEmptyResponse,
} from "~/__tests__/fixtures/market-data";

jest.mock("next/cache", () => ({
  unstable_cache: jest.fn((loader: () => Promise<unknown>) => loader),
}));

// Mock the market data service
global.fetch = jest.fn();

describe("/api/market-data/historical", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Reset fetch mock
    (global.fetch as jest.Mock).mockReset();
  });

  describe("Success Cases", () => {
    it("should return historical prices for valid stock code with 6m period", async () => {
      // Mock successful backend response
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => mockHistoricalPrices.CBA.sixMonths,
      });

      const request = new NextRequest(
        "http://localhost:3020/api/market-data/historical",
        {
          method: "POST",
          body: JSON.stringify({ stockCode: "CBA", period: "6m" }),
        },
      );

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data).toHaveProperty("prices");
      expect(Array.isArray(data.prices)).toBe(true);
      expect(data.prices.length).toBeGreaterThan(0);
      expect(data.prices[0]).toHaveProperty("stockCode", "CBA");
    });

    it("should default to 3m period when period not specified", async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => mockHistoricalPrices.CBA.sixMonths,
      });

      const request = new NextRequest(
        "http://localhost:3020/api/market-data/historical",
        {
          method: "POST",
          body: JSON.stringify({ stockCode: "CBA" }),
        },
      );

      const response = await POST(request);

      expect(response.status).toBe(200);
      // Verify the fetch was called with default period
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining(
          "/marketdata.v1.MarketDataService/GetHistoricalPrices",
        ),
        expect.objectContaining({
          method: "POST",
          body: expect.stringContaining('"period":"3m"'),
        }),
      );
    });

    it("should cache successful historical responses at the server edge", async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => mockHistoricalPrices.CBA.sixMonths,
      });

      const request = new NextRequest(
        "http://localhost:3020/api/market-data/historical",
        {
          method: "POST",
          body: JSON.stringify({ stockCode: "cba", period: "6m" }),
        },
      );

      const response = await POST(request);

      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe(
        "public, max-age=300, s-maxage=86400, stale-while-revalidate=86400",
      );
      expect(response.headers.get("X-Shorted-Market-Cache")).toBe("HITABLE");
    });
  });

  describe("Error Handling", () => {
    it("should return empty prices array for invalid stock code", async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 400,
      });

      const request = new NextRequest(
        "http://localhost:3020/api/market-data/historical",
        {
          method: "POST",
          body: JSON.stringify({ stockCode: "INVALID", period: "6m" }),
        },
      );

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data).toEqual({ prices: [] });
    });

    it("should return empty prices array for 404 response", async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: false,
        status: 404,
      });

      const request = new NextRequest(
        "http://localhost:3020/api/market-data/historical",
        {
          method: "POST",
          body: JSON.stringify({ stockCode: "NOTFOUND", period: "6m" }),
        },
      );

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data).toEqual({ prices: [] });
    });

    it("should return 500 error when market data service is unavailable", async () => {
      (global.fetch as jest.Mock).mockRejectedValueOnce(
        new Error("Network error"),
      );

      const request = new NextRequest(
        "http://localhost:3020/api/market-data/historical",
        {
          method: "POST",
          body: JSON.stringify({ stockCode: "CBA", period: "6m" }),
        },
      );

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(500);
      expect(data).toHaveProperty("error");
    });

    it("should handle malformed request body gracefully", async () => {
      const request = new NextRequest(
        "http://localhost:3020/api/market-data/historical",
        {
          method: "POST",
          body: "invalid json",
        },
      );

      const response = await POST(request);

      expect(response.status).toBe(500);
    });

    it("should return empty array when backend returns empty data", async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => mockEmptyResponse,
      });

      const request = new NextRequest(
        "http://localhost:3020/api/market-data/historical",
        {
          method: "POST",
          body: JSON.stringify({ stockCode: "NODATA", period: "6m" }),
        },
      );

      const response = await POST(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(data).toEqual({ prices: [] });
    });
  });

  describe("GET handler (browser & CDN cacheable)", () => {
    it("serves historical prices via GET query params with browser + CDN Cache-Control", async () => {
      (global.fetch as jest.Mock).mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => mockHistoricalPrices.CBA.sixMonths,
      });

      const request = new NextRequest(
        "http://localhost:3020/api/market-data/historical?stockCode=cba&period=6M",
        { method: "GET" },
      );

      const response = await GET(request);
      const data = await response.json();

      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toContain("public");
      expect(response.headers.get("Cache-Control")).toContain("max-age=300");
      expect(response.headers.get("Cache-Control")).toContain("s-maxage=86400");
      expect(data.prices[0].stockCode).toBe("CBA");
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/marketdata.v1.MarketDataService/GetHistoricalPrices"),
        expect.objectContaining({
          body: JSON.stringify({ stockCode: "CBA", period: "6m" }),
        }),
      );
    });
  });
});
