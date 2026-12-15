function luminance(color) {
    const channels = [1, 3, 5].map((offset) => {
        const value = Number.parseInt(color.slice(offset, offset + 2), 16) / 255;
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}
/** WCAG relative-luminance ratio for the schema's opaque six-digit colors. */
export function contrastRatio(foreground, background) {
    const first = luminance(foreground);
    const second = luminance(background);
    return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}
/**
 * Give a chart mark at least 3:1 contrast against an opaque surface. Both inputs
 * are six-digit hex colours. Preserve the palette where it already works.
 */
export function chartMarkColor(color, surface) {
    if (contrastRatio(color, surface) >= 3)
        return color;
    const target = luminance(surface) < 0.18 ? 255 : 0;
    const rgb = [1, 3, 5].map(i => Number.parseInt(color.slice(i, i + 2), 16));
    for (let amount = 1; amount <= 32; amount++) {
        const mix = rgb.map(c => Math.round(c + (target - c) * amount / 32));
        const candidate = "#" + mix.map(c => c.toString(16).padStart(2, "0")).join("");
        if (contrastRatio(candidate, surface) >= 3)
            return candidate;
    }
    return color;
}
