import {
  calculateMovers,
  formatPercentage,
  formatChange,
} from "../shorts-calculations";
import { type TimeSeriesData } from "~/gen/stocks/v1alpha1/stocks_pb";

describe("shorts-calculations", () => {
  describe("formatPercentage", () => {
    it("should format numbers as percentages with 2 decimal places", () => {
      expect(formatPercentage(5.123)).toBe("5.12%");
      expect(formatPercentage(10.5)).toBe("10.50%");
      expect(formatPercentage(0)).toBe("0.00%");
    });
  });

  describe("formatChange", () => {
    it("should format positive changes with + sign", () => {
      expect(formatChange(5.5)).toBe("+5.50%");
      expect(formatChange(0.12)).toBe("+0.12%");
    });

    it("should format negative changes with - sign", () => {
      expect(formatChange(-5.5)).toBe("-5.50%");
      expect(formatChange(-0.12)).toBe("-0.12%");
    });

    it("should format zero with + sign", () => {
      expect(formatChange(0)).toBe("+0.00%");
      expect(formatChange(-0.004)).toBe("+0.00%");
    });
  });

  describe("calculateMovers", () => {
    const createMockStock = (
      productCode: string,
      name: string,
      latestPosition: number,
      points: Array<{ shortPosition: number; timestamp: { seconds: bigint; nanos: number } }>,
    ): TimeSeriesData => ({
      productCode,
      name,
      latestShortPosition: latestPosition,
      points,
      totalProductInIssue: 1000000,
      reportedShortPositions: 50000,
      percentageShorted: latestPosition,
    });

    it("should calculate biggest gainers correctly for 3m period", () => {
      const now = Date.now();
      const oneMonthAgo = now - 90 * 24 * 60 * 60 * 1000;

      // Create points showing an increase from 5% to 10%
      const points = Array.from({ length: 50 }, (_, i) => ({
        shortPosition: 5 + (i * 5) / 50, // Gradual increase
        timestamp: {
          seconds: BigInt(Math.floor((oneMonthAgo + (i * (now - oneMonthAgo)) / 50) / 1000)),
          nanos: 0,
        },
      }));

      const data = [
        createMockStock("CBA", "Commonwealth Bank", 10, points),
        createMockStock("BHP", "BHP Group", 5, [
          { shortPosition: 5, timestamp: { seconds: BigInt(Math.floor(oneMonthAgo / 1000)), nanos: 0 } },
          { shortPosition: 5, timestamp: { seconds: BigInt(Math.floor(now / 1000)), nanos: 0 } },
        ]),
      ];

      const result = calculateMovers(data);

      // BHP did not move, so it is no gainer.
      expect(result.biggestGainers.map(({ productCode }) => productCode)).toEqual(["CBA"]);
      expect(result.biggestGainers[0]?.change).toBe(5);
    });

    it("should calculate biggest losers correctly", () => {
      const now = Date.now();
      const oneMonthAgo = now - 90 * 24 * 60 * 60 * 1000;

      // Create points showing a decrease from 10% to 5%
      const points = Array.from({ length: 50 }, (_, i) => ({
        shortPosition: 10 - (i * 5) / 50, // Gradual decrease
        timestamp: {
          seconds: BigInt(Math.floor((oneMonthAgo + (i * (now - oneMonthAgo)) / 50) / 1000)),
          nanos: 0,
        },
      }));

      const data = [
        createMockStock("WOW", "Woolworths", 5, points),
      ];

      const result = calculateMovers(data);

      expect(result.biggestLosers).toHaveLength(1);
      expect(result.biggestLosers[0]?.productCode).toBe("WOW");
      expect(result.biggestLosers[0]?.change).toBeLessThan(0);
    });

    it("should calculate most volatile stocks correctly", () => {
      const now = Date.now();

      // Create volatile stock with high range
      const volatilePoints = [
        { shortPosition: 5, timestamp: { seconds: BigInt(Math.floor(now / 1000)), nanos: 0 } },
        { shortPosition: 15, timestamp: { seconds: BigInt(Math.floor(now / 1000)), nanos: 0 } },
        { shortPosition: 8, timestamp: { seconds: BigInt(Math.floor(now / 1000)), nanos: 0 } },
      ];

      // Create stable stock with low range
      const stablePoints = [
        { shortPosition: 5, timestamp: { seconds: BigInt(Math.floor(now / 1000)), nanos: 0 } },
        { shortPosition: 6, timestamp: { seconds: BigInt(Math.floor(now / 1000)), nanos: 0 } },
        { shortPosition: 5.5, timestamp: { seconds: BigInt(Math.floor(now / 1000)), nanos: 0 } },
      ];

      const data = [
        createMockStock("VOL", "Volatile Stock", 10, volatilePoints),
        createMockStock("STB", "Stable Stock", 5.5, stablePoints),
      ];

      const result = calculateMovers(data);

      expect(result.mostVolatile).toHaveLength(2);
      expect(result.mostVolatile[0]?.productCode).toBe("VOL");
      expect(result.mostVolatile[0]?.volatility).toBe(10); // 15 - 5
    });

    it("should handle stocks with no points", () => {
      const data = [
        createMockStock("EMPTY", "Empty Stock", 5, []),
      ];

      const result = calculateMovers(data);

      expect(result.mostShorted[0]?.change).toBe(0);
      expect(result.biggestGainers).toEqual([]);
      expect(result.biggestLosers).toEqual([]);
      expect(result.mostVolatile[0]?.volatility).toBe(0);
    });

    it("should limit results to top 10 for each category", () => {
      const now = Date.now();
      const oneMonthAgo = now - 90 * 24 * 60 * 60 * 1000;

      // 30 stocks: half fell and half rose, each by its own amount
      const data = Array.from({ length: 30 }, (_, n) => {
        const i = n - 14.5;
        const points = [
          { shortPosition: 20, timestamp: { seconds: BigInt(Math.floor(oneMonthAgo / 1000)), nanos: 0 } },
          { shortPosition: 20 + i, timestamp: { seconds: BigInt(Math.floor(now / 1000)), nanos: 0 } },
        ];
        return createMockStock(`STOCK${n}`, `Stock ${n}`, 20 + i, points);
      });

      const result = calculateMovers(data);

      expect(result.biggestGainers).toHaveLength(10);
      expect(result.biggestLosers).toHaveLength(10);
      expect(result.mostVolatile).toHaveLength(10);
    });

    it("output must be JSON-serializable (no BigInt)", () => {
      // Regression test: protobuf responses contain BigInt fields (timestamp.seconds).
      // calculateMovers must strip them via toSerializable() so the output can be
      // passed as React props and cached via JSON.stringify.
      // See: memory/ssr-url-regression.md
      const now = Date.now();
      const oneMonthAgo = now - 30 * 24 * 60 * 60 * 1000;

      const data = [
        createMockStock("CBA", "Commonwealth Bank", 10, [
          { shortPosition: 5, timestamp: { seconds: BigInt(Math.floor(oneMonthAgo / 1000)), nanos: 0 } },
          { shortPosition: 10, timestamp: { seconds: BigInt(Math.floor(now / 1000)), nanos: 0 } },
        ]),
        createMockStock("BHP", "BHP Group", 5, [
          { shortPosition: 7, timestamp: { seconds: BigInt(Math.floor(oneMonthAgo / 1000)), nanos: 0 } },
          { shortPosition: 5, timestamp: { seconds: BigInt(Math.floor(now / 1000)), nanos: 0 } },
        ]),
      ];

      const result = calculateMovers(data);

      // JSON.stringify throws "Do not know how to serialize a BigInt" if any BigInt leaks through
      expect(() => JSON.stringify(result)).not.toThrow();

      // Verify the output is actually populated (not just empty arrays)
      expect(result.biggestGainers.length).toBeGreaterThan(0);
      expect(result.biggestLosers.length).toBeGreaterThan(0);
      expect(result.mostVolatile.length).toBeGreaterThan(0);
    });

    // Three months hold about 63 reports. The mean of the last 40 less the mean of the first 40,
    // which share 17, read +1.35 for a stock that rose 3.19, and left the largest fall out.
    it("measures a rise from the period's first report to the latest, in whatever order they come", () => {
      const day = 86_400;
      const series = (from: number, to: number) =>
        Array.from({ length: 63 }, (_, i) => ({
          shortPosition: from + ((to - from) * i) / 62,
          timestamp: { seconds: BigInt(1_790_000_000 + i * day), nanos: 0 },
        }));
      const data = [
        createMockStock("LTR", "Liontown", 13.6, series(10.41, 13.6).reverse()),
        createMockStock("IEL", "IDP Education", 8, series(11.24, 8)),
      ];

      const { biggestGainers, biggestLosers } = calculateMovers(data);

      expect(biggestGainers.map(({ productCode, change }) => [productCode, change.toFixed(2)])).toEqual([["LTR", "3.19"]]);
      expect(biggestLosers.map(({ productCode, change }) => [productCode, change.toFixed(2)])).toEqual([["IEL", "-3.24"]]);
    });

    it("orders the most shorted by position, not by change", () => {
      const at = (seconds: number) => ({ seconds: BigInt(seconds), nanos: 0 });
      const data = [
        createMockStock("LTR", "Liontown", 13.6, [
          { shortPosition: 5, timestamp: at(1) },
          { shortPosition: 13.6, timestamp: at(2) },
        ]),
        createMockStock("LYC", "Lynas", 17.07, [
          { shortPosition: 17.5, timestamp: at(1) },
          { shortPosition: 17.07, timestamp: at(2) },
        ]),
      ];

      const { mostShorted } = calculateMovers(data);

      expect(mostShorted.map(({ productCode }) => productCode)).toEqual(["LYC", "LTR"]);
      expect(mostShorted[0]?.change).toBeCloseTo(-0.43);
    });
  });
});
