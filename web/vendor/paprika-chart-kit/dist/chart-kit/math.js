const nulls = (n) => new Array(n).fill(null);
const isFiniteNum = (v) => typeof v === "number" && Number.isFinite(v);
/** Simple moving average over window n. Any missing observation breaks that window. */
export function sma(values, n) {
    const out = nulls(values.length);
    if (n < 1 || !Number.isInteger(n) || values.length < n)
        return out;
    for (let i = n - 1; i < values.length; i++) {
        let sum = 0;
        let ok = true;
        for (let j = i - n + 1; j <= i; j++) {
            const v = values[j];
            if (!isFiniteNum(v)) {
                ok = false;
                break;
            }
            sum += v;
        }
        if (ok)
            out[i] = sum / n;
    }
    return out;
}
/**
 * Exponential moving average seeded from the first n finite observations in each contiguous run.
 * Missing observations break the run so an EMA never bridges across a telemetry gap.
 */
export function ema(values, n) {
    const out = nulls(values.length);
    if (n < 1 || !Number.isInteger(n) || values.length < n)
        return out;
    const k = 2 / (n + 1);
    let start = 0;
    while (start < values.length) {
        while (start < values.length && !isFiniteNum(values[start]))
            start++;
        let end = start;
        while (end < values.length && isFiniteNum(values[end]))
            end++;
        if (end - start >= n) {
            let seed = 0;
            for (let i = start; i < start + n; i++)
                seed += values[i];
            let prev = seed / n;
            out[start + n - 1] = prev;
            for (let i = start + n; i < end; i++) {
                prev = values[i] * k + prev * (1 - k);
                out[i] = prev;
            }
        }
        start = end + 1;
    }
    return out;
}
/** Bollinger bands (middle SMA plus/minus k population standard deviations) over window n. */
export function bollingerBands(values, n, k = 2) {
    const middle = nulls(values.length);
    const upper = nulls(values.length);
    const lower = nulls(values.length);
    if (n < 2 || !Number.isInteger(n) || values.length < n) {
        return { middle, upper, lower };
    }
    for (let i = n - 1; i < values.length; i++) {
        let sum = 0;
        let ok = true;
        for (let j = i - n + 1; j <= i; j++) {
            const v = values[j];
            if (!isFiniteNum(v)) {
                ok = false;
                break;
            }
            sum += v;
        }
        if (!ok)
            continue;
        const mean = sum / n;
        let sq = 0;
        for (let j = i - n + 1; j <= i; j++) {
            const d = values[j] - mean;
            sq += d * d;
        }
        const sd = Math.sqrt(sq / n);
        middle[i] = mean;
        upper[i] = mean + k * sd;
        lower[i] = mean - k * sd;
    }
    return { middle, upper, lower };
}
/** Rolling z-score: (x - mean_n) / std_n. Null when the window is incomplete or flat. */
export function zScore(values, n) {
    const out = nulls(values.length);
    if (n < 2 || !Number.isInteger(n) || values.length < n)
        return out;
    for (let i = n - 1; i < values.length; i++) {
        const cur = values[i];
        if (!isFiniteNum(cur))
            continue;
        let sum = 0;
        let valid = true;
        for (let j = i - n + 1; j <= i; j++) {
            const v = values[j];
            if (!isFiniteNum(v)) {
                valid = false;
                break;
            }
            sum += v;
        }
        if (!valid)
            continue;
        const mean = sum / n;
        let sq = 0;
        for (let j = i - n + 1; j <= i; j++) {
            const d = values[j] - mean;
            sq += d * d;
        }
        const sd = Math.sqrt(sq / n);
        if (sd > 1e-12)
            out[i] = (cur - mean) / sd;
    }
    return out;
}
/**
 * N-period rate of change:
 * - diff: x[i] - x[i - n]
 * - pct: ((x[i] - x[i - n]) / |x[i - n]|) * 100
 */
export function rateOfChange(values, n, mode = "diff") {
    const out = nulls(values.length);
    if (n < 1 || !Number.isInteger(n) || values.length <= n)
        return out;
    for (let i = n; i < values.length; i++) {
        const cur = values[i];
        const prev = values[i - n];
        if (!isFiniteNum(cur) || !isFiniteNum(prev))
            continue;
        if (mode === "diff") {
            out[i] = cur - prev;
        }
        else if (Math.abs(prev) > 1e-12) {
            out[i] = ((cur - prev) / Math.abs(prev)) * 100;
        }
    }
    return out;
}
/**
 * Peak-to-trough drawdown % from running maximum: ((x - peak) / peak) * 100.
 * Always <= 0 for positive series; missing values stay null without resetting peak.
 */
export function drawdown(values) {
    const out = nulls(values.length);
    let peak = -Infinity;
    for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (!isFiniteNum(v) || v <= 0)
            continue;
        if (v > peak)
            peak = v;
        if (peak > 0)
            out[i] = ((v - peak) / peak) * 100;
    }
    return out;
}
/** Rolling N-period Pearson correlation in [-1, 1] between two aligned series. */
export function rollingCorrelation(a, b, n) {
    const len = Math.min(a.length, b.length);
    const out = nulls(len);
    if (n < 2 || !Number.isInteger(n) || len < n)
        return out;
    for (let i = n - 1; i < len; i++) {
        let sumA = 0;
        let sumB = 0;
        let valid = true;
        for (let j = i - n + 1; j <= i; j++) {
            const va = a[j];
            const vb = b[j];
            if (!isFiniteNum(va) || !isFiniteNum(vb)) {
                valid = false;
                break;
            }
            sumA += va;
            sumB += vb;
        }
        if (!valid)
            continue;
        const meanA = sumA / n;
        const meanB = sumB / n;
        let cov = 0;
        let varA = 0;
        let varB = 0;
        for (let j = i - n + 1; j <= i; j++) {
            const da = a[j] - meanA;
            const db = b[j] - meanB;
            cov += da * db;
            varA += da * da;
            varB += db * db;
        }
        const denom = Math.sqrt(varA * varB);
        if (denom > 1e-12)
            out[i] = Math.max(-1, Math.min(1, cov / denom));
    }
    return out;
}
/** Rebase a series to base (default 100) at its first finite non-zero observation. */
export function normalizedIndex(values, base = 100) {
    const out = nulls(values.length);
    let anchor = null;
    for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (!isFiniteNum(v))
            continue;
        if (anchor === null) {
            if (Math.abs(v) <= 1e-12)
                continue;
            anchor = v;
        }
        out[i] = (v / anchor) * base;
    }
    return out;
}
/** Rolling N-period empirical percentile rank in [0, 100]. */
export function percentileRank(values, n) {
    const out = nulls(values.length);
    if (n < 2 || !Number.isInteger(n) || values.length < n)
        return out;
    for (let i = n - 1; i < values.length; i++) {
        const cur = values[i];
        if (!isFiniteNum(cur))
            continue;
        let countValid = 0;
        let countLessOrEq = 0;
        for (let j = i - n + 1; j <= i; j++) {
            const v = values[j];
            if (!isFiniteNum(v))
                continue;
            countValid++;
            if (v <= cur)
                countLessOrEq++;
        }
        if (countValid >= Math.ceil(n * 0.75)) {
            out[i] = (countLessOrEq / countValid) * 100;
        }
    }
    return out;
}
/** Element-wise spread a[i] - b[i]. Missing inputs stay null. */
export function seriesSpread(a, b) {
    const len = Math.min(a.length, b.length);
    const out = nulls(len);
    for (let i = 0; i < len; i++) {
        const va = a[i];
        const vb = b[i];
        if (isFiniteNum(va) && isFiniteNum(vb))
            out[i] = va - vb;
    }
    return out;
}
/** Element-wise ratio a[i] / b[i]. Missing inputs or near-zero denominators stay null. */
export function seriesRatio(a, b) {
    const len = Math.min(a.length, b.length);
    const out = nulls(len);
    for (let i = 0; i < len; i++) {
        const va = a[i];
        const vb = b[i];
        if (isFiniteNum(va) && isFiniteNum(vb) && Math.abs(vb) > 1e-12) {
            out[i] = va / vb;
        }
    }
    return out;
}
/** Declarative overlay transform runner for dashboards and interactive chart tools. */
export function applyOverlayTransform(values, spec) {
    switch (spec.fn) {
        case "raw":
            return { line: values.map((v) => (isFiniteNum(v) ? v : null)) };
        case "sma":
            return { line: sma(values, spec.window ?? 10) };
        case "ema":
            return { line: ema(values, spec.window ?? 10) };
        case "bollinger": {
            const bands = bollingerBands(values, spec.window ?? 12, spec.k ?? 2);
            return { line: bands.middle, bands };
        }
        case "zscore":
            return { line: zScore(values, spec.window ?? 12), unitSuffix: "σ" };
        case "roc_diff":
            return { line: rateOfChange(values, spec.window ?? 5, "diff"), unitSuffix: "pp" };
        case "roc_pct":
            return { line: rateOfChange(values, spec.window ?? 5, "pct"), unitSuffix: "%" };
        case "drawdown":
            return { line: drawdown(values), unitSuffix: "%" };
        case "percentile":
            return { line: percentileRank(values, spec.window ?? 20), unitSuffix: "th" };
        case "rebased":
            return { line: normalizedIndex(values, spec.base ?? 100), unitSuffix: "" };
    }
}
/** Apply an OverlayTransformSpec directly to timestamped chart-kit Point observations. */
export function transformPoints(points, spec) {
    const values = points.map((point) => point.value);
    const result = applyOverlayTransform(values, spec);
    const toPoints = (series) => points.map((point, index) => ({
        timestamp: point.timestamp,
        value: series[index] ?? null,
    }));
    return {
        line: toPoints(result.line),
        ...(result.bands
            ? {
                bands: {
                    middle: toPoints(result.bands.middle),
                    upper: toPoints(result.bands.upper),
                    lower: toPoints(result.bands.lower),
                },
            }
            : {}),
        ...(result.unitSuffix !== undefined ? { unitSuffix: result.unitSuffix } : {}),
    };
}
