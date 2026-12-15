/** WCAG relative-luminance ratio for the schema's opaque six-digit colors. */
export declare function contrastRatio(foreground: string, background: string): number;
/**
 * Give a chart mark at least 3:1 contrast against an opaque surface. Both inputs
 * are six-digit hex colours. Preserve the palette where it already works.
 */
export declare function chartMarkColor(color: string, surface: string): string;
