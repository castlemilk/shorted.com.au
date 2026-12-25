export type HousingSeriesFormat = "aud" | "percent" | "index" | "count";
export type HousingSeriesTransform = "level" | "yoy";

export interface HousingSeriesPoint {
  date: Date;
  value: number;
}

export interface ProtobufLikeSeriesPoint {
  period?: {
    seconds?: bigint | number | string;
  };
  value: number;
}

export function toSeriesPoints(points: readonly ProtobufLikeSeriesPoint[]): HousingSeriesPoint[] {
  const result: HousingSeriesPoint[] = [];

  for (const point of points) {
    if (point.period?.seconds === undefined) continue;

    const date = new Date(Number(point.period.seconds) * 1000);
    if (Number.isNaN(date.getTime())) continue;

    result.push({ date, value: point.value });
  }

  return result;
}

export function transformSeries(
  points: HousingSeriesPoint[],
  transform: HousingSeriesTransform,
): HousingSeriesPoint[] {
  if (transform === "level") return points;

  const pointsByMonth = new Map(
    points.map((point) => [
      `${point.date.getUTCFullYear()}-${point.date.getUTCMonth()}`,
      point.value,
    ]),
  );

  return points.flatMap((point) => {
    const priorValue = pointsByMonth.get(
      `${point.date.getUTCFullYear() - 1}-${point.date.getUTCMonth()}`,
    );
    if (priorValue === undefined || priorValue === 0) return [];

    return [{ date: point.date, value: ((point.value - priorValue) / priorValue) * 100 }];
  });
}

/**
 * The series that have something to draw, each with its label. With `intersection`, only the
 * dates every one of them covers.
 */
export function comparableSeries(
  responses: readonly ({ points: readonly ProtobufLikeSeriesPoint[] } | null | undefined)[],
  definitions: readonly { label: string }[],
  transform: HousingSeriesTransform,
  align: "union" | "intersection",
): Array<{ label: string; points: HousingSeriesPoint[] }> {
  const availableSeries = responses.flatMap((response, index) => {
    const definition = definitions[index];
    if (!response || !definition) return [];

    const points = transformSeries(toSeriesPoints(response.points), transform).filter(
      (point) => Number.isFinite(point.date.getTime()) && Number.isFinite(point.value),
    );

    return points.length >= 2 ? [{ label: definition.label, points }] : [];
  });

  if (align !== "intersection" || availableSeries.length < 2) {
    return availableSeries;
  }

  const starts = availableSeries.map(({ points }) =>
    Math.min(...points.map(({ date }) => date.getTime())),
  );
  const ends = availableSeries.map(({ points }) =>
    Math.max(...points.map(({ date }) => date.getTime())),
  );
  const sharedStart = Math.max(...starts);
  const sharedEnd = Math.min(...ends);
  if (sharedStart > sharedEnd) return [];

  return availableSeries.flatMap(({ label, points }) => {
    const alignedPoints = points.filter(({ date }) => {
      const timestamp = date.getTime();
      return timestamp >= sharedStart && timestamp <= sharedEnd;
    });
    return alignedPoints.length >= 2 ? [{ label, points: alignedPoints }] : [];
  });
}

export function formatHousingValue(value: number, format: HousingSeriesFormat): string {
  if (format === "percent") {
    return `${value.toFixed(2).replace(/\.00$/, "").replace(/(\.\d)0$/, "$1")}%`;
  }
  if (format === "index") return value.toFixed(0);
  if (format === "count") {
    const abs = Math.abs(value);
    if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
    if (abs >= 10_000) return `${Math.round(value / 1_000)}k`;
    return Math.round(value).toLocaleString("en-AU");
  }

  if (value >= 1_000_000_000_000) return `$${(value / 1_000_000_000_000).toFixed(2)}T`;
  if (value >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(2)}B`;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(2)}M`;
  if (value >= 1_000) return `$${Math.round(value / 1_000)}k`;
  return `$${Math.round(value)}`;
}
