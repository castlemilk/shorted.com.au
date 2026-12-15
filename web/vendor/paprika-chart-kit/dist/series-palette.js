// The categorical series palette. --gamma-series-1..8 in gamma/gamma-theme.module.css is the one source of series
// colour: renderers take a slot by index here, and a series colour rule can name a role. Series colours are
// categorical, not status: they must stay clear of the --gamma-status-* marks (insights-theme.contract.test.tsx enforces it).
// SERIES_HEX mirrors the CSS for canvas and SVG uses that cannot read custom properties; the same test keeps them equal.
export const SERIES_SLOTS = 8;
/** Semantic roles. Each names a slot, so a rule can say "server errors" without a hex value. */
export const SERIES_ROLES = ["traffic", "success", "client-error", "server-error", "p50", "p95", "p99"];
/** The 1-based slot each role aliases in gamma-theme.module.css. Two roles never share a slot. */
export const SERIES_ROLE_SLOT = {
    traffic: 2,
    success: 5,
    "client-error": 3,
    "server-error": 7,
    p50: 1,
    p95: 6,
    p99: 4,
};
/** Each block's --gamma-series-1..8 values, in slot order. */
export const SERIES_HEX = {
    light: ["#0c8d9e", "#451bcd", "#d95f19", "#900b69", "#476e04", "#9457ce", "#de5f79", "#89890d"],
    dark: ["#09b2c7", "#796ce0", "#e86518", "#cd4b92", "#689b1a", "#ad8ed1", "#e3406a", "#a2a203"],
    compact: ["#09b2c7", "#796ce0", "#e86518", "#cd4b92", "#689b1a", "#ad8ed1", "#e3406a", "#a2a203"],
};
/** Curated multi-series styling palettes selectable per widget and in the Chart Explorer. */
export const SERIES_PALETTE_NAMES = ["paprika", "ocean", "ember", "forest", "vivid", "mono"];
export const NAMED_PALETTES = {
    paprika: ["#b65332", "#0c8d9e", "#476e04", "#6d4ad1", "#d98219", "#c74878", "#2d7a9c", "#8f6c1a"],
    ocean: ["#0ea5e9", "#06b6d4", "#3b82f6", "#14b8a6", "#6366f1", "#0284c7", "#2dd4bf", "#38bdf8"],
    ember: ["#e86518", "#d97706", "#e11d48", "#f59e0b", "#b65332", "#f97316", "#be123c", "#fbbf24"],
    forest: ["#16a34a", "#0d9488", "#65a30d", "#059669", "#84cc16", "#0891b2", "#22c55e", "#4d7c0f"],
    vivid: ["#06b6d4", "#8b5cf6", "#f43f5e", "#10b981", "#f59e0b", "#3b82f6", "#ec4899", "#84cc16"],
    mono: ["#2563eb", "#4f46e5", "#64748b", "#0f766e", "#475569", "#334155", "#0284c7", "#94a3b8"],
};
/** The slot colour for a series index. Indexes wrap after eight; the light value is the fallback outside a Gamma scope. */
export function seriesSlot(index, palette) {
    const slot = ((Math.trunc(index) % SERIES_SLOTS) + SERIES_SLOTS) % SERIES_SLOTS;
    if (palette && NAMED_PALETTES[palette])
        return NAMED_PALETTES[palette][slot];
    return `var(--gamma-series-${slot + 1}, ${SERIES_HEX.light[slot]})`;
}
/** Slot colours in order, as the renderers consume them. */
export const SERIES_PALETTE = Array.from({ length: SERIES_SLOTS }, (_, index) => seriesSlot(index));
/** The colour a role resolves to in the active theme. */
export function seriesRole(role) {
    return `var(--gamma-series-${role}, ${SERIES_HEX.light[SERIES_ROLE_SLOT[role] - 1]})`;
}
/** The hex value of a slot in one theme, for canvas and SVG output that cannot read custom properties. */
export function seriesHex(index, theme = "light", palette) {
    const slot = ((Math.trunc(index) % SERIES_SLOTS) + SERIES_SLOTS) % SERIES_SLOTS;
    if (palette && NAMED_PALETTES[palette])
        return NAMED_PALETTES[palette][slot];
    return SERIES_HEX[theme][slot];
}
