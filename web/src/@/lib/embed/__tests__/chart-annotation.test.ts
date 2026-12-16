import {
  MAX_CHART_NOTE_LENGTH,
  annotationQuery,
  parseAnnotationMark,
  parseSharedIndicators,
  readChartAnnotation,
  sanitizeChartNote,
} from "../chart-annotation";

describe("chart-annotation", () => {
  it("strips control characters, HTML angle brackets, and caps length", () => {
    expect(sanitizeChartNote("  <b>Shorts</b>\nclimbed\tfast  ")).toBe(
      "bShorts/b climbed fast",
    );
    expect(sanitizeChartNote("   \n\t  ")).toBeNull();
    expect(sanitizeChartNote(null)).toBeNull();

    const long = "a".repeat(MAX_CHART_NOTE_LENGTH + 40);
    expect(sanitizeChartNote(long)).toHaveLength(MAX_CHART_NOTE_LENGTH);
  });

  it("validates highlight dates against ISO calendar and upper bound", () => {
    expect(parseAnnotationMark("2026-10-28", "2026-11-04")).toBe("2026-10-28");
    expect(parseAnnotationMark("2026-11-05", "2026-11-04")).toBeNull();
    expect(parseAnnotationMark("2026-02-30", "2026-11-04")).toBeNull();
    expect(parseAnnotationMark("2009-12-31", "2026-11-04")).toBeNull();
  });

  it("allowlists, deduplicates, and caps indicator lists", () => {
    expect(
      parseSharedIndicators(
        "sma20, UNKNOWN, bb20, sma20, rsi14, macd, short-zscore, ema20",
      ),
    ).toEqual(["sma20", "bb20", "rsi14", "macd", "short-zscore"]);
    expect(parseSharedIndicators("nope,bad")).toEqual([]);
  });

  it("omits absent annotation query params so bare links stay identical", () => {
    expect(annotationQuery(null)).toEqual({});
    expect(annotationQuery({ note: "   ", mark: "invalid", indicators: [] })).toEqual({
      note: undefined,
      mark: undefined,
      ind: undefined,
    });
    expect(
      annotationQuery({
        note: "Half-year update",
        mark: "2026-10-28",
        indicators: ["sma20", "short-zscore"],
      }),
    ).toEqual({
      note: "Half-year update",
      mark: "2026-10-28",
      ind: "sma20,short-zscore",
    });
  });

  it("round-trips annotation fields through URLSearchParams", () => {
    const params = new URLSearchParams({
      note: "Watch short climb",
      mark: "2026-10-28",
      ind: "sma20,bb20",
    });
    expect(readChartAnnotation(params, "2026-11-04")).toEqual({
      note: "Watch short climb",
      mark: "2026-10-28",
      indicators: ["sma20", "bb20"],
    });
  });
});
