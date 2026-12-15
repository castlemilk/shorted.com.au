"use client";
/** @jsxRuntime automatic */
"use client";
import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import { arc, pie } from "d3-shape";
/** Preserves caller order. Scaling first keeps relative shares finite even when the raw sum would overflow. */
export function pieLayout(items, read, outerRadius, innerRadius) {
    const largest = items.reduce((largest, item) => Math.max(largest, read(item)), 0);
    const weight = (value) => largest > 0 ? value / largest : 0;
    const slices = pie().value(item => weight(read(item))).sort(null)(items);
    const path = arc().innerRadius(innerRadius).outerRadius(outerRadius).padAngle(.024).cornerRadius(3);
    const total = slices.reduce((sum, slice) => sum + slice.value, 0);
    return { slices, path, weight, total };
}
export function PieShadow({ id }) {
    return (_jsx("defs", { children: _jsx("filter", { id: id, x: "-25%", y: "-25%", width: "150%", height: "150%", children: _jsx("feDropShadow", { dx: "0", dy: "4", stdDeviation: "4", floodColor: "#000000", floodOpacity: "0.24" }) }) }));
}
/** Animate only the visible mark. The transparent path keeps the pointer target stationary. */
export function PieSlice({ slice, path, fill, active, dimmed, lift = 10, shadowId, stroke, transition }) {
    const theta = (slice.startAngle + slice.endAngle) / 2 - Math.PI / 2;
    const offset = active ? lift : 0;
    return (_jsxs(_Fragment, { children: [_jsx("path", { d: path, fill: fill, stroke: stroke ?? "var(--widget-background, var(--gamma-bg, #ffffff))", strokeWidth: active ? 2 : 1.2, filter: offset && shadowId ? `url(#${shadowId})` : undefined, opacity: dimmed ? .78 : 1, pointerEvents: "none", style: {
                    transform: `translate(${Math.cos(theta) * offset}px, ${Math.sin(theta) * offset}px)`,
                    transition: transition ?? "transform 160ms cubic-bezier(0.22, 1, 0.36, 1)",
                } }), _jsx("path", { d: path, fill: "transparent", "data-pie-hit": "" })] }));
}
