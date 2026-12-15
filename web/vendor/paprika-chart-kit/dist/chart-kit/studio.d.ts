import type { ReactNode } from "react";
import { type SeriesPaletteName } from "../series-palette.js";
export { STYLE_LOOKS, type ChartLook } from "./style-looks.js";
export { createSeededRng, pickDifferent, randomBarStyle, randomPieStyle, randomSeriesStyle, randomStatStyle, CURVES, GRID_STYLES, CELL_SIZES, } from "./random-style.js";
/** Share the Chart Browser's controls without requiring its CSS, icons or dashboard store. */
export declare function StyleActions({ onRandomise, onReset, shuffleIcon, resetIcon, randomClassName, resetClassName, children }: {
    onRandomise: () => void;
    onReset?: () => void;
    shuffleIcon?: ReactNode;
    resetIcon?: ReactNode;
    randomClassName?: string;
    resetClassName?: string;
    children?: ReactNode;
}): import("react").JSX.Element;
type Look = {
    id: string;
    label: string;
    summary?: string;
    patch: {
        palette?: SeriesPaletteName;
    };
};
export declare function StylePresets<T extends Look>({ looks, active, onSelect, preview, className, buttonClassName, swatchClassName, children, }: {
    looks: readonly T[];
    active?: string;
    onSelect: (look: T) => void;
    preview?: (look: T) => ReactNode;
    className?: string;
    buttonClassName?: string;
    swatchClassName?: string;
    children?: ReactNode;
}): import("react").JSX.Element;
export declare function StyleSegment<T extends string>({ label, className, options, value, onChange, children }: {
    label: string;
    className?: string;
    options: readonly T[];
    value: T;
    onChange: (value: T) => void;
    children: (value: T) => ReactNode;
}): import("react").JSX.Element;
