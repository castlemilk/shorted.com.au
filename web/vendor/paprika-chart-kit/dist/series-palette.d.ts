export declare const SERIES_SLOTS = 8;
/** Semantic roles. Each names a slot, so a rule can say "server errors" without a hex value. */
export declare const SERIES_ROLES: readonly ["traffic", "success", "client-error", "server-error", "p50", "p95", "p99"];
export type SeriesRole = (typeof SERIES_ROLES)[number];
/** The 1-based slot each role aliases in gamma-theme.module.css. Two roles never share a slot. */
export declare const SERIES_ROLE_SLOT: Readonly<Record<SeriesRole, number>>;
export type SeriesTheme = "light" | "dark" | "compact";
/** Each block's --gamma-series-1..8 values, in slot order. */
export declare const SERIES_HEX: Readonly<Record<SeriesTheme, readonly string[]>>;
/** Curated multi-series styling palettes selectable per widget and in the Chart Explorer. */
export declare const SERIES_PALETTE_NAMES: readonly ["paprika", "ocean", "ember", "forest", "vivid", "mono"];
export type SeriesPaletteName = (typeof SERIES_PALETTE_NAMES)[number];
export declare const NAMED_PALETTES: Readonly<Record<SeriesPaletteName, readonly string[]>>;
/** The slot colour for a series index. Indexes wrap after eight; the light value is the fallback outside a Gamma scope. */
export declare function seriesSlot(index: number, palette?: SeriesPaletteName): string;
/** Slot colours in order, as the renderers consume them. */
export declare const SERIES_PALETTE: readonly string[];
/** The colour a role resolves to in the active theme. */
export declare function seriesRole(role: SeriesRole): string;
/** The hex value of a slot in one theme, for canvas and SVG output that cannot read custom properties. */
export declare function seriesHex(index: number, theme?: SeriesTheme, palette?: SeriesPaletteName): string;
