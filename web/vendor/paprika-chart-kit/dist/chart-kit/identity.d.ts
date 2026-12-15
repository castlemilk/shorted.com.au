import { type SeriesPaletteName, type SeriesRole } from "../series-palette.js";
export type SeriesColorRule = {
    label: string;
    value: string;
    color?: string;
    role?: SeriesRole;
};
/**
 * How a widget assigns colours. "name" (the default, and what documents without the option get) keys each series to
 * its identity. "index" keeps the older order-based slots, so a series' colour follows its position in the result.
 */
export declare const SERIES_COLOR_MODES: readonly ["name", "index"];
export type SeriesColorMode = (typeof SERIES_COLOR_MODES)[number];
export declare const DEFAULT_SERIES_COLOR_MODE: SeriesColorMode;
/** The first rule whose exact label and value match. */
export declare function matchingSeriesRule(labels: Readonly<Record<string, string>>, rules: readonly SeriesColorRule[] | undefined): SeriesColorRule | undefined;
/** The first rule whose exact label and value match sets the colour; a rule names a hex colour or a role. */
export declare function resolveSeriesColor(labels: Readonly<Record<string, string>>, rules: readonly SeriesColorRule[] | undefined, fallback: string): string;
/**
 * Well-known labels that name a role without an authored rule. Only these keys are recognised:
 * - status, status_code, http_status, http_status_code or response_code, carrying a status class (2xx, 4xx or 5xx).
 *   Class values only: a numeric code such as 200 or 500 never takes a role, because codes that share a role would
 *   share a colour. Numeric codes take their identity colour, so 200 and 201 stay distinct.
 * - quantile (0.5, 0.95, 0.99, or p50, p95, p99) or percentile (50, 95, 99, or p50, p95, p99) map to p50, p95 and p99.
 * Histogram bucket bounds (le) are not quantiles and are never read here. Series names are never parsed.
 */
export declare const WELL_KNOWN_STATUS_LABELS: readonly ["status", "status_code", "http_status", "http_status_code", "response_code"];
/** Quantile labels; the value names the percentile, as 0.5 or p50 for quantile, and 50 or p50 for percentile. */
export declare const WELL_KNOWN_PERCENTILE_LABELS: readonly ["quantile", "percentile"];
export declare function wellKnownSeriesRole(labels: Readonly<Record<string, string>>): SeriesRole | undefined;
export interface SeriesColorSubject {
    id?: string;
    name?: string;
    labels?: Readonly<Record<string, string>>;
}
/**
 * The identity a series keeps across widgets, refreshes and providers. It is its labels (without __name__), so a
 * Prometheus series {service="checkout"} and a record group whose service is "checkout" share one identity. A series
 * with no such labels is identified by its name.
 */
export declare function seriesIdentity(subject: SeriesColorSubject): string;
export declare function isGenericSeries(subject: SeriesColorSubject): boolean;
/** FNV-1a, 32 bit, over the UTF-8 bytes of the text. */
export declare function fnv1a32(text: string): number;
/** The home palette slot of an identity. */
export declare function identitySlot(identity: string): number;
export interface SeriesColorInput {
    mode?: SeriesColorMode;
    rules?: readonly SeriesColorRule[];
    palette?: SeriesPaletteName;
    /**
     * The widget's own colour. In name mode it applies only when the widget draws a single series, and then it
     * overrides that series' hashed slot (not a rule, a well-known role, or the generic slot). In index mode it applies
     * to the first position, as it always has.
     */
    widgetColor?: string;
}
/** A drawn colour. `slot` is the zero-based palette slot when the colour is a shared slot or role, so the editor can show its hex. */
export interface SeriesColorChoice {
    color: string;
    slot?: number;
}
/**
 * The series a widget's own colour applies to: the first position in index mode, otherwise the first series in
 * identity order. It is -1 when there are no series. The palette swatch in the editor shows this series' colour.
 */
export declare function widgetColorSeriesIndex(subjects: readonly SeriesColorSubject[], mode?: SeriesColorMode): number;
/**
 * One colour per series, in the order of `subjects`. Name mode does not depend on that order: series are visited in
 * identity order, and a hashed series steps to the next free slot when its home slot is taken, so no two series in
 * one widget share a slot while slots remain. Precedence: an authored rule, a well-known label role, the widget colour
 * (single-series widgets only), then the hashed slot; a series with no identity takes slot 0. Index mode keeps the
 * older order-based slots.
 */
export declare function assignSeriesColors(subjects: readonly SeriesColorSubject[], input?: SeriesColorInput): SeriesColorChoice[];
/** The fields of a widget that decide its series colours. */
export interface SeriesColorWidget {
    color?: string;
    options?: {
        seriesColors?: readonly SeriesColorRule[];
        seriesColorMode?: SeriesColorMode;
        palette?: SeriesPaletteName;
    };
}
/**
 * The colour of every series in a result, in result order. Renderers call this with the whole result, never a
 * zoomed, filtered or truncated slice, so hiding or zooming a series cannot recolour the others.
 * `rules` replaces the widget's options.seriesColors; rich metrics passes the rules from its plugin configuration.
 */
export declare function widgetSeriesColors(series: readonly SeriesColorSubject[], widget: SeriesColorWidget, rules?: readonly SeriesColorRule[]): SeriesColorChoice[];
