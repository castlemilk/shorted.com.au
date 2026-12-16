const isFiniteNum = (v) => typeof v === "number" && Number.isFinite(v);
/**
 * Summarize a series truthfully. Empty or all-null inputs produce null statistics
 * and coverageRatio 0 rather than fabricating zeros.
 */
export function summarizeSeries(input) {
    let first = null;
    let previous = null;
    let latest = null;
    let min = Infinity;
    let max = -Infinity;
    let sum = 0;
    let observedCount = 0;
    let missingCount = 0;
    const observedValues = [];
    for (const item of input) {
        const value = typeof item === "object" && item !== null ? item.value : item;
        if (!isFiniteNum(value)) {
            missingCount++;
            continue;
        }
        observedCount++;
        observedValues.push(value);
        if (first === null)
            first = value;
        previous = latest;
        latest = value;
        if (value < min)
            min = value;
        if (value > max)
            max = value;
        sum += value;
    }
    const total = observedCount + missingCount;
    if (observedCount === 0) {
        return {
            latest: null,
            previous: null,
            first: null,
            min: null,
            max: null,
            mean: null,
            stdDev: null,
            deltaAbs: null,
            deltaPct: null,
            observedCount: 0,
            missingCount,
            coverageRatio: 0,
        };
    }
    const mean = sum / observedCount;
    let sq = 0;
    for (const v of observedValues) {
        const d = v - mean;
        sq += d * d;
    }
    const stdDev = Math.sqrt(sq / observedCount);
    const deltaAbs = latest !== null && previous !== null ? latest - previous : null;
    const deltaPct = deltaAbs !== null && previous !== null && Math.abs(previous) > 1e-12
        ? (deltaAbs / Math.abs(previous)) * 100
        : null;
    return {
        latest,
        previous,
        first,
        min,
        max,
        mean,
        stdDev,
        deltaAbs,
        deltaPct,
        observedCount,
        missingCount,
        coverageRatio: total > 0 ? observedCount / total : 0,
    };
}
/**
 * As-of align a secondary time series onto a primary series' timestamps.
 * Never looks into the future and never carries forward past maxGapMs (default 0 = exact timestamp match).
 */
export function alignSeries(primary, secondary, options = {}) {
    const maxGapMs = Math.max(0, options.maxGapMs ?? 0);
    const sortedPrimary = [...primary].sort((a, b) => a.timestamp - b.timestamp);
    const sortedSecondary = [...secondary]
        .filter((p) => Number.isFinite(p.timestamp))
        .sort((a, b) => a.timestamp - b.timestamp);
    const out = [];
    let j = 0;
    let lastValid = null;
    for (const p of sortedPrimary) {
        while (j < sortedSecondary.length &&
            sortedSecondary[j].timestamp <= p.timestamp) {
            const candidate = sortedSecondary[j];
            if (isFiniteNum(candidate.value)) {
                lastValid = candidate;
            }
            else {
                // Explicit gap breaks carry-forward so missing observations are never bridged.
                lastValid = null;
            }
            j++;
        }
        const secValue = lastValid !== null && p.timestamp - lastValid.timestamp <= maxGapMs
            ? lastValid.value
            : null;
        out.push({
            timestamp: p.timestamp,
            primary: isFiniteNum(p.value) ? p.value : null,
            secondary: secValue,
        });
    }
    return out;
}
function niceStep(roughStep) {
    if (!Number.isFinite(roughStep) || roughStep <= 0)
        return 1;
    const exponent = Math.floor(Math.log10(roughStep));
    const fraction = roughStep / 10 ** exponent;
    let niceFraction;
    if (fraction <= 1)
        niceFraction = 1;
    else if (fraction <= 2)
        niceFraction = 2;
    else if (fraction <= 2.5)
        niceFraction = 2.5;
    else if (fraction <= 5)
        niceFraction = 5;
    else
        niceFraction = 10;
    return niceFraction * 10 ** exponent;
}
/** Compute clean 1/2/2.5/5 * 10^n axis ticks and padded domain bounds. */
export function niceDomain(values, options = {}) {
    const tickCount = Math.max(2, Math.floor(options.tickCount ?? 5));
    const includeZero = options.includeZero ?? false;
    const padRatio = Math.max(0, options.padRatio ?? 0.08);
    let rawMin = Infinity;
    let rawMax = -Infinity;
    for (const v of values) {
        if (!isFiniteNum(v))
            continue;
        if (v < rawMin)
            rawMin = v;
        if (v > rawMax)
            rawMax = v;
    }
    if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) {
        return { min: 0, max: 1, step: 0.25, ticks: [0, 0.25, 0.5, 0.75, 1] };
    }
    if (includeZero) {
        rawMin = Math.min(rawMin, 0);
        rawMax = Math.max(rawMax, 0);
    }
    if (rawMin === rawMax) {
        const delta = Math.abs(rawMin) > 1e-9 ? Math.abs(rawMin) * 0.2 : 1;
        rawMin -= delta;
        rawMax += delta;
    }
    else if (padRatio > 0) {
        const span = rawMax - rawMin;
        const paddedMin = rawMin - span * padRatio;
        rawMin = rawMin >= 0 && paddedMin < 0 ? 0 : paddedMin;
        rawMax += span * padRatio;
    }
    const step = niceStep((rawMax - rawMin) / (tickCount - 1));
    const min = Math.floor(rawMin / step) * step;
    const max = Math.ceil(rawMax / step) * step;
    const ticks = [];
    const count = Math.min(20, Math.round((max - min) / step));
    for (let i = 0; i <= count; i++) {
        const value = Number((min + i * step).toPrecision(12));
        ticks.push(Object.is(value, -0) ? 0 : value);
    }
    return { min, max, step, ticks };
}
/** Format a numeric metric with unit semantics; missing values render as an em dash. */
export function formatMetricValue(value, unit = "number", options = {}) {
    if (!isFiniteNum(value))
        return "—";
    const sign = options.signed && value > 0 ? "+" : "";
    const currency = options.currencySymbol ?? "$";
    switch (unit) {
        case "percent":
            return `${sign}${value.toFixed(options.decimals ?? 1)}%`;
        case "pp":
            return `${sign}${value.toFixed(options.decimals ?? 1)}pp`;
        case "sigma":
            return `${sign}${value.toFixed(options.decimals ?? 2)}σ`;
        case "ratio":
            return `${sign}${value.toFixed(options.decimals ?? 2)}x`;
        case "bps":
            return `${sign}${Math.round(value)} bps`;
        case "currency": {
            const abs = Math.abs(value);
            const prefix = value < 0 ? `-${currency}` : `${sign}${currency}`;
            return `${prefix}${abs.toFixed(options.decimals ?? 2)}`;
        }
        case "compact": {
            const abs = Math.abs(value);
            const neg = value < 0 ? "-" : sign;
            const d = options.decimals ?? 1;
            if (abs >= 1e9)
                return `${neg}${(abs / 1e9).toFixed(d)}B`;
            if (abs >= 1e6)
                return `${neg}${(abs / 1e6).toFixed(d)}M`;
            if (abs >= 1e3)
                return `${neg}${(abs / 1e3).toFixed(d)}K`;
            return `${neg}${abs.toFixed(options.decimals ?? 0)}`;
        }
        case "number":
            return `${sign}${value.toFixed(options.decimals ?? 2)}`;
    }
}
