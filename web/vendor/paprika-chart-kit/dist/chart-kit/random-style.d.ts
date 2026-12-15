export declare const CURVES: readonly ["linear", "monotone", "step"];
export declare const DISPLAYS: readonly ["line", "area"];
export declare const GRID_STYLES: readonly ["solid", "dashed", "dotted"];
declare const STAT_TONES: readonly ["surface", "subtle-fill", "accent"];
declare const STAT_LABEL_POSITIONS: readonly ["top-left", "top-right"];
declare const SPARKLINE_PLACEMENTS: readonly ["background", "side"];
export declare const BAR_RADII: readonly [0, 3, 6, 9];
export declare const LINE_WIDTHS: readonly [1.5, 2, 2.5, 3];
export declare const FILL_OPACITIES: readonly [0.14, 0.2, 0.26, 0.34];
export declare const CELL_SIZES: readonly ["compact", "comfortable", "spacious"];
export declare function createSeededRng(seed: number): () => number;
export declare function pick<T>(rng: () => number, items: readonly T[]): T;
export declare function pickDifferent<T>(rng: () => number, items: readonly T[], current: T | undefined): T;
export declare function randomSeriesStyle(rng: () => number, allowPoints?: boolean): {
    display: "line" | "area";
    curve: "linear" | "step" | "monotone";
    lineWidth: 2 | 3 | 2.5 | 1.5;
    fillOpacity: 0.14 | 0.34 | 0.2 | 0.26;
    showPoints: boolean;
    showGrid: boolean;
    gridX: boolean;
    gridStyle: "solid" | "dashed" | "dotted";
    showLegend: boolean;
    legendStats: boolean;
};
export declare function randomBarStyle(rng: () => number, currentOptions: {
    barGap?: number;
    barRadius?: number;
}): {
    stacked: boolean;
    barGap: number;
    barRadius: number;
    gridStyle: "solid" | "dashed" | "dotted";
    showGrid: boolean;
    showLegend: boolean;
    showValues: boolean;
};
export declare function randomStatStyle(rng: () => number, currentOptions: {
    statTone?: (typeof STAT_TONES)[number];
    statLabelPosition?: (typeof STAT_LABEL_POSITIONS)[number];
    sparklinePlacement?: (typeof SPARKLINE_PLACEMENTS)[number];
}): {
    statTone: "subtle-fill" | "accent" | "surface";
    statLabelPosition: "top-left" | "top-right";
    showSparkline: boolean;
    sparklinePlacement: "background" | "side";
};
export declare function randomPieStyle(rng: () => number, donut: unknown): {
    pieHoverRaise: boolean;
    pieCallout: boolean;
    showTooltip: boolean;
    configPatch: {
        donut: boolean;
    };
};
export {};
