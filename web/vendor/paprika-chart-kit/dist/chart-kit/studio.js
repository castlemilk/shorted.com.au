"use client";
/** @jsxRuntime automatic */
"use client";
import { jsxs as _jsxs, Fragment as _Fragment, jsx as _jsx } from "react/jsx-runtime";
import { seriesHex } from "../series-palette.js";
export { STYLE_LOOKS } from "./style-looks.js";
export { createSeededRng, pickDifferent, randomBarStyle, randomPieStyle, randomSeriesStyle, randomStatStyle, CURVES, GRID_STYLES, CELL_SIZES, } from "./random-style.js";
/** Share the Chart Browser's controls without requiring its CSS, icons or dashboard store. */
export function StyleActions({ onRandomise, onReset, shuffleIcon, resetIcon, randomClassName, resetClassName, children }) {
    return (_jsxs(_Fragment, { children: [_jsxs("button", { type: "button", className: randomClassName, "data-testid": "randomise-style", onClick: onRandomise, children: [shuffleIcon, "Randomise style"] }), children, onReset && (_jsxs("button", { type: "button", className: resetClassName, "data-testid": "reset-style", onClick: onReset, children: [resetIcon, "Reset"] }))] }));
}
export function StylePresets({ looks, active, onSelect, preview, className, buttonClassName, swatchClassName, children, }) {
    return (_jsxs("div", { className: className, role: "group", "aria-label": "Style presets", children: [children, looks.map(look => (_jsxs("button", { type: "button", className: buttonClassName, title: look.summary, "aria-pressed": active === look.id, "data-active": active === look.id ? "true" : undefined, onClick: () => onSelect(look), children: [preview ? preview(look) : (_jsx("span", { className: swatchClassName, "aria-hidden": "true", children: [0, 1, 2].map(slot => (_jsx("i", { style: { background: seriesHex(slot, "light", look.patch.palette ?? "paprika") } }, slot))) })), look.label] }, look.id)))] }));
}
export function StyleSegment({ label, className, options, value, onChange, children }) {
    return (_jsx("span", { className: className, role: "group", "aria-label": label, children: options.map(option => (_jsx("button", { type: "button", "aria-pressed": option === value, onClick: () => onChange(option), children: children(option) }, option))) }));
}
