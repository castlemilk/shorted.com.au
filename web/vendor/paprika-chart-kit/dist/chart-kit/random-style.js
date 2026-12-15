// Keep the random draws in a fixed order so a saved seed reproduces a look.
export const CURVES = ["linear", "monotone", "step"];
export const DISPLAYS = ["line", "area"];
export const GRID_STYLES = ["solid", "dashed", "dotted"];
const STAT_TONES = ["surface", "subtle-fill", "accent"];
const STAT_LABEL_POSITIONS = ["top-left", "top-right"];
const SPARKLINE_PLACEMENTS = ["background", "side"];
export const BAR_RADII = [0, 3, 6, 9];
const BAR_GAPS = [0.06, 0.16, 0.28, 0.44];
export const LINE_WIDTHS = [1.5, 2, 2.5, 3];
export const FILL_OPACITIES = [0.14, 0.2, 0.26, 0.34];
export const CELL_SIZES = ["compact", "comfortable", "spacious"];
export function createSeededRng(seed) {
    let state = (Math.floor(seed) ^ 0x9e3779b9) >>> 0;
    if (state === 0)
        state = 0x6d2b79f5;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}
export function pick(rng, items) {
    return items[Math.floor(rng() * items.length) % items.length];
}
export function pickDifferent(rng, items, current) {
    const candidates = items.filter((item) => item !== current);
    if (!candidates.length)
        return items[0];
    return pick(rng, candidates);
}
export function randomSeriesStyle(rng, allowPoints = true) {
    const display = pick(rng, DISPLAYS);
    const curve = pick(rng, CURVES);
    const gridStyle = pick(rng, GRID_STYLES);
    const showPoints = allowPoints ? rng() > 0.58 : false;
    const legendStats = rng() > 0.28;
    const gridX = rng() > 0.55;
    const lineWidth = pick(rng, LINE_WIDTHS);
    const fillOpacity = pick(rng, FILL_OPACITIES);
    return {
        display,
        curve,
        lineWidth,
        fillOpacity,
        showPoints,
        showGrid: true,
        gridX,
        gridStyle,
        showLegend: true,
        legendStats,
    };
}
export function randomBarStyle(rng, currentOptions) {
    return {
        stacked: rng() > 0.5,
        barGap: pickDifferent(rng, BAR_GAPS, currentOptions.barGap),
        barRadius: pickDifferent(rng, BAR_RADII, currentOptions.barRadius),
        gridStyle: pick(rng, GRID_STYLES),
        showGrid: rng() > 0.15,
        showLegend: rng() > 0.2,
        showValues: rng() > 0.35,
    };
}
export function randomStatStyle(rng, currentOptions) {
    return {
        statTone: pickDifferent(rng, STAT_TONES, currentOptions.statTone),
        statLabelPosition: pickDifferent(rng, STAT_LABEL_POSITIONS, currentOptions.statLabelPosition),
        showSparkline: true,
        sparklinePlacement: pickDifferent(rng, SPARKLINE_PLACEMENTS, currentOptions.sparklinePlacement),
    };
}
export function randomPieStyle(rng, donut) {
    return {
        pieHoverRaise: rng() > 0.2,
        pieCallout: rng() > 0.25,
        showTooltip: rng() > 0.15,
        configPatch: { donut: donut === undefined ? rng() > 0.45 : !donut },
    };
}
