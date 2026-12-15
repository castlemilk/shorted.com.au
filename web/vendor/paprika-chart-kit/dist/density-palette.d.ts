/** Magnitude uses an ordered, theme-aware scale in distributions and
 * geographic/honeycomb heatmaps. Categorical and status colours stay separate. */
export declare const densityPalette: string[];
export type ColorRampName = "paprika" | "viridis" | "thermal" | "ocean" | "emerald" | "plasma";
export declare const COLOR_RAMP_NAMES: readonly ColorRampName[];
/** Returns a 24-step colour ramp for density heatmaps and hexmaps. */
export declare function getDensityRamp(ramp?: ColorRampName): readonly string[];
/** Returns a 24-step concrete hex ramp for SVG/table fills that also need WCAG ink computation. */
export declare function getDensityHexRamp(ramp?: ColorRampName, theme?: "light" | "dark"): readonly string[];
/** Samples a concrete hex colour from the selected ramp at ratio in [0, 1]. */
export declare function sampleDensityHex(ramp: ColorRampName | undefined, ratio: number, theme?: "light" | "dark"): string;
/** Builds a CSS linear-gradient string representing the active ramp. */
export declare function densityRampGradient(ramp?: ColorRampName, theme?: "light" | "dark"): string;
