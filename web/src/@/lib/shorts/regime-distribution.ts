import type { DailyShortPoint } from "~/app/actions/getDailyShortSeries";

export interface RegimeBucket {
  id: "low" | "moderate" | "elevated" | "crowded" | "extreme";
  label: string;
  minInclusive: number;
  maxExclusive: number | null;
  days: number;
  sharePct: number;
  isCurrent: boolean;
}

export interface HistogramBin {
  from: number;
  to: number;
  count: number;
  sharePct: number;
  containsCurrent: boolean;
}

export interface ShortRegimeDistribution {
  observations: number;
  firstDate: string;
  latestDate: string;
  currentPct: number;
  percentileAllTime: number;
  percentile3Y: number | null;
  minPct: number;
  p25Pct: number;
  medianPct: number;
  meanPct: number;
  p75Pct: number;
  p90Pct: number;
  maxPct: number;
  stdDevPct: number;
  zScore: number | null;
  currentBucket: RegimeBucket["id"];
  buckets: RegimeBucket[];
  histogram: HistogramBin[];
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

function percentileRank(values: number[], target: number): number {
  if (values.length === 0) return 0;
  let belowOrEqual = 0;
  for (const v of values) {
    if (v <= target) belowOrEqual++;
  }
  return (belowOrEqual / values.length) * 100;
}

const BUCKET_DEFS: ReadonlyArray<{
  id: RegimeBucket["id"];
  label: string;
  minInclusive: number;
  maxExclusive: number | null;
}> = [
  { id: "low", label: "< 2%", minInclusive: 0, maxExclusive: 2 },
  { id: "moderate", label: "2% – 5%", minInclusive: 2, maxExclusive: 5 },
  { id: "elevated", label: "5% – 10%", minInclusive: 5, maxExclusive: 10 },
  { id: "crowded", label: "10% – 15%", minInclusive: 10, maxExclusive: 15 },
  { id: "extreme", label: "≥ 15%", minInclusive: 15, maxExclusive: null },
];

function bucketIdFor(pct: number): RegimeBucket["id"] {
  for (const def of BUCKET_DEFS) {
    if (pct >= def.minInclusive && (def.maxExclusive === null || pct < def.maxExclusive)) {
      return def.id;
    }
  }
  return "low";
}

/**
 * Computes historical short-interest distribution, percentile ranks, z-score,
 * regime buckets, and a 16-bin histogram directly from cached `DailyShortPoint[]`.
 */
export function computeShortRegimeDistribution(
  series: readonly DailyShortPoint[],
): ShortRegimeDistribution | null {
  const clean = series.filter((pt) => Number.isFinite(pt.pct) && pt.pct >= 0);
  if (clean.length < 20) return null;

  const latest = clean[clean.length - 1]!;
  const first = clean[0]!;
  const currentPct = latest.pct;
  const values = clean.map((p) => p.pct);
  const sorted = [...values].sort((a, b) => a - b);

  const meanPct = values.reduce((acc, v) => acc + v, 0) / values.length;
  const variance =
    values.reduce((acc, v) => acc + (v - meanPct) * (v - meanPct), 0) /
    values.length;
  const stdDevPct = Math.sqrt(variance);
  const zScore = stdDevPct > 1e-6 ? (currentPct - meanPct) / stdDevPct : null;

  // 3-year trailing window (approx 756 trading days / 1095 calendar days)
  const latestMs = Date.parse(latest.date);
  const cutoff3Y = Number.isFinite(latestMs)
    ? latestMs - 3 * 365.25 * 86_400_000
    : NaN;
  const last3Y = Number.isFinite(cutoff3Y)
    ? clean.filter((p) => Date.parse(p.date) >= cutoff3Y).map((p) => p.pct)
    : [];
  const percentile3Y =
    last3Y.length >= 20 ? percentileRank(last3Y, currentPct) : null;

  const currentBucket = bucketIdFor(currentPct);
  const counts = new Map<RegimeBucket["id"], number>();
  for (const v of values) {
    const id = bucketIdFor(v);
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }

  const buckets: RegimeBucket[] = BUCKET_DEFS.map((def) => {
    const days = counts.get(def.id) ?? 0;
    return {
      ...def,
      days,
      sharePct: (days / values.length) * 100,
      isCurrent: def.id === currentBucket,
    };
  });

  // 16-bin histogram over [min, max]
  const minPct = sorted[0]!;
  const maxPct = sorted[sorted.length - 1]!;
  const binCount = 16;
  const span = Math.max(0.5, maxPct - minPct);
  const width = span / binCount;
  const binCounts = new Array<number>(binCount).fill(0);
  for (const v of values) {
    const idx = Math.min(binCount - 1, Math.max(0, Math.floor((v - minPct) / width)));
    binCounts[idx] = (binCounts[idx] ?? 0) + 1;
  }
  const currentBinIdx = Math.min(
    binCount - 1,
    Math.max(0, Math.floor((currentPct - minPct) / width)),
  );
  const histogram: HistogramBin[] = binCounts.map((count, idx) => ({
    from: minPct + idx * width,
    to: minPct + (idx + 1) * width,
    count,
    sharePct: (count / values.length) * 100,
    containsCurrent: idx === currentBinIdx,
  }));

  return {
    observations: values.length,
    firstDate: first.date,
    latestDate: latest.date,
    currentPct,
    percentileAllTime: percentileRank(values, currentPct),
    percentile3Y,
    minPct,
    p25Pct: quantile(sorted, 0.25),
    medianPct: quantile(sorted, 0.5),
    meanPct,
    p75Pct: quantile(sorted, 0.75),
    p90Pct: quantile(sorted, 0.9),
    maxPct,
    stdDevPct,
    zScore,
    currentBucket,
    buckets,
    histogram,
  };
}
