/** Magnitude uses an ordered, theme-aware scale in distributions and
 * geographic/honeycomb heatmaps. Categorical and status colours stay separate. */
export const densityPalette = Array.from({ length: 24 }, (_, index) => `var(--gamma-density-${index})`);
export const COLOR_RAMP_NAMES = [
    "paprika",
    "viridis",
    "thermal",
    "ocean",
    "emerald",
    "plasma",
];
function lerpHex(a, b, t) {
    const pa = [1, 3, 5].map((i) => Number.parseInt(a.slice(i, i + 2), 16));
    const pb = [1, 3, 5].map((i) => Number.parseInt(b.slice(i, i + 2), 16));
    return `#${pa
        .map((v, idx) => Math.round(v + (pb[idx] - v) * t).toString(16).padStart(2, "0"))
        .join("")}`;
}
function buildRamp(stops, steps = 24) {
    const result = [];
    for (let i = 0; i < steps; i++) {
        const pos = (i / (steps - 1)) * (stops.length - 1);
        const low = Math.floor(pos);
        const high = Math.min(stops.length - 1, low + 1);
        result.push(lerpHex(stops[low], stops[high], pos - low));
    }
    return result;
}
const CUSTOM_RAMPS = {
    viridis: buildRamp(["#440154", "#3b528b", "#21918c", "#5ec962", "#fde725"]),
    thermal: buildRamp(["#1a2b4c", "#5b3b8c", "#c84630", "#e98a15", "#f6d746"]),
    ocean: buildRamp(["#dbeafe", "#60a5fa", "#2563eb", "#1d4ed8", "#0f172a"]),
    emerald: buildRamp(["#d1fae5", "#6ee7b7", "#10b981", "#047857", "#064e3b"]),
    plasma: buildRamp(["#0d0887", "#7e03a8", "#cc4778", "#f89540", "#f0f921"]),
};
const PAPRIKA_HEX_LIGHT = buildRamp(["#f4ece4", "#e6cdb8", "#d89f74", "#c56f42", "#a53f20", "#6e2212"]);
const PAPRIKA_HEX_DARK = buildRamp(["#261e1a", "#4a2e20", "#7c4227", "#b65332", "#de7b52", "#f6c1a2"]);
/** Returns a 24-step colour ramp for density heatmaps and hexmaps. */
export function getDensityRamp(ramp) {
    if (!ramp || ramp === "paprika")
        return densityPalette;
    return CUSTOM_RAMPS[ramp] ?? densityPalette;
}
/** Returns a 24-step concrete hex ramp for SVG/table fills that also need WCAG ink computation. */
export function getDensityHexRamp(ramp, theme = "light") {
    if (!ramp || ramp === "paprika")
        return theme === "dark" ? PAPRIKA_HEX_DARK : PAPRIKA_HEX_LIGHT;
    return CUSTOM_RAMPS[ramp] ?? (theme === "dark" ? PAPRIKA_HEX_DARK : PAPRIKA_HEX_LIGHT);
}
/** Samples a concrete hex colour from the selected ramp at ratio in [0, 1]. */
export function sampleDensityHex(ramp, ratio, theme = "light") {
    const palette = getDensityHexRamp(ramp, theme);
    const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
    const index = Math.min(palette.length - 1, Math.floor(clamped * palette.length));
    return palette[index];
}
/** Builds a CSS linear-gradient string representing the active ramp. */
export function densityRampGradient(ramp, theme = "light") {
    const palette = getDensityHexRamp(ramp, theme);
    const picks = [0, 6, 12, 18, palette.length - 1].map((i) => palette[i]);
    return `linear-gradient(90deg, ${picks.join(", ")})`;
}
