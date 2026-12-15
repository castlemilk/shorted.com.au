import { SERIES_ROLE_SLOT, SERIES_SLOTS, seriesRole, seriesSlot } from "../series-palette.js";
/**
 * How a widget assigns colours. "name" (the default, and what documents without the option get) keys each series to
 * its identity. "index" keeps the older order-based slots, so a series' colour follows its position in the result.
 */
export const SERIES_COLOR_MODES = ["name", "index"];
export const DEFAULT_SERIES_COLOR_MODE = "name";
/** The first rule whose exact label and value match. */
export function matchingSeriesRule(labels, rules) {
    return rules?.find(entry => labels[entry.label] === entry.value);
}
/** The first rule whose exact label and value match sets the colour; a rule names a hex colour or a role. */
export function resolveSeriesColor(labels, rules, fallback) {
    const rule = matchingSeriesRule(labels, rules);
    if (!rule)
        return fallback;
    return rule.color ?? (rule.role ? seriesRole(rule.role) : fallback);
}
/**
 * Well-known labels that name a role without an authored rule. Only these keys are recognised:
 * - status, status_code, http_status, http_status_code or response_code, carrying a status class (2xx, 4xx or 5xx).
 *   Class values only: a numeric code such as 200 or 500 never takes a role, because codes that share a role would
 *   share a colour. Numeric codes take their identity colour, so 200 and 201 stay distinct.
 * - quantile (0.5, 0.95, 0.99, or p50, p95, p99) or percentile (50, 95, 99, or p50, p95, p99) map to p50, p95 and p99.
 * Histogram bucket bounds (le) are not quantiles and are never read here. Series names are never parsed.
 */
export const WELL_KNOWN_STATUS_LABELS = ["status", "status_code", "http_status", "http_status_code", "response_code"];
/** Quantile labels; the value names the percentile, as 0.5 or p50 for quantile, and 50 or p50 for percentile. */
export const WELL_KNOWN_PERCENTILE_LABELS = ["quantile", "percentile"];
const STATUS_CLASS = /^([245])xx$/i;
const STATUS_CLASS_ROLES = { "2": "success", "4": "client-error", "5": "server-error" };
const QUANTILE_ROLES = new Map([[0.5, "p50"], [0.95, "p95"], [0.99, "p99"]]);
const PERCENTILE_ROLES = new Map([[50, "p50"], [95, "p95"], [99, "p99"]]);
const PERCENTILE_NAME = /^p(50|95|99)$/i;
const percentileName = (value) => {
    const match = PERCENTILE_NAME.exec(value);
    return match ? `p${match[1]}` : undefined;
};
function statusClassRole(value) {
    const match = STATUS_CLASS.exec(value ?? "");
    return match ? STATUS_CLASS_ROLES[match[1]] : undefined;
}
export function wellKnownSeriesRole(labels) {
    for (const key of WELL_KNOWN_STATUS_LABELS) {
        const role = statusClassRole(labels[key]);
        if (role)
            return role;
    }
    const tables = { quantile: QUANTILE_ROLES, percentile: PERCENTILE_ROLES };
    for (const key of WELL_KNOWN_PERCENTILE_LABELS) {
        const value = labels[key];
        if (value === undefined)
            continue;
        const role = tables[key].get(Number(value)) ?? percentileName(value);
        if (role)
            return role;
    }
    return undefined;
}
/** The labels that make up identity: every label but __name__, sorted, so label order cannot change it. */
function identityLabelText(labels) {
    return Object.keys(labels ?? {})
        .filter(key => key !== "__name__")
        .sort()
        .map(key => `${key}=${labels[key]}`)
        .join(", ");
}
/**
 * The identity a series keeps across widgets, refreshes and providers. It is its labels (without __name__), so a
 * Prometheus series {service="checkout"} and a record group whose service is "checkout" share one identity. A series
 * with no such labels is identified by its name.
 */
export function seriesIdentity(subject) {
    if (subject.id)
        return subject.id;
    return identityLabelText(subject.labels) || subject.name || "";
}
/**
 * A series with no identity of its own: no stable id, no labels besides __name__, and a name that is absent or only a fallback
 * ("Value", "Series N"). All such series draw the first slot, so a lone unlabelled series reads the same everywhere.
 */
const GENERIC_NAME = /^(Value|Series \d+)$/;
export function isGenericSeries(subject) {
    if (subject.id)
        return false;
    return !identityLabelText(subject.labels) && (!subject.name || GENERIC_NAME.test(subject.name));
}
/** FNV-1a, 32 bit, over the UTF-8 bytes of the text. */
export function fnv1a32(text) {
    let hash = 0x811c9dc5;
    for (const byte of new TextEncoder().encode(text)) {
        hash ^= byte;
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
}
/** The murmur3 finaliser. FNV-1a's low bits depend on few input bits, so the finaliser spreads every bit before the slot is taken. */
function fmix32(hash) {
    let h = hash >>> 0;
    h ^= h >>> 16;
    h = Math.imul(h, 0x85ebca6b);
    h ^= h >>> 13;
    h = Math.imul(h, 0xc2b2ae35);
    h ^= h >>> 16;
    return h >>> 0;
}
/** The home palette slot of an identity. */
export function identitySlot(identity) {
    return fmix32(fnv1a32(identity)) % SERIES_SLOTS;
}
function ruleChoice(rule) {
    if (rule.color !== undefined)
        return { color: rule.color };
    const role = rule.role;
    return { color: seriesRole(role), slot: SERIES_ROLE_SLOT[role] - 1 };
}
function roleChoice(role) {
    return { color: seriesRole(role), slot: SERIES_ROLE_SLOT[role] - 1 };
}
const compareText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/** Subjects in identity order, ties broken by their labels and then their position. */
function identityOrder(subjects) {
    return subjects
        .map((subject, index) => ({ index, identity: seriesIdentity(subject), labels: JSON.stringify(Object.entries(subject.labels ?? {}).sort(([a], [b]) => compareText(a, b))) }))
        .sort((a, b) => compareText(a.identity, b.identity) || compareText(a.labels, b.labels) || a.index - b.index);
}
/**
 * The series a widget's own colour applies to: the first position in index mode, otherwise the first series in
 * identity order. It is -1 when there are no series. The palette swatch in the editor shows this series' colour.
 */
export function widgetColorSeriesIndex(subjects, mode = DEFAULT_SERIES_COLOR_MODE) {
    if (!subjects.length)
        return -1;
    return mode === "index" ? 0 : identityOrder(subjects)[0].index;
}
/**
 * One colour per series, in the order of `subjects`. Name mode does not depend on that order: series are visited in
 * identity order, and a hashed series steps to the next free slot when its home slot is taken, so no two series in
 * one widget share a slot while slots remain. Precedence: an authored rule, a well-known label role, the widget colour
 * (single-series widgets only), then the hashed slot; a series with no identity takes slot 0. Index mode keeps the
 * older order-based slots.
 */
export function assignSeriesColors(subjects, input = {}) {
    const rules = input.rules ?? [];
    const widgetColor = input.widgetColor;
    const palette = input.palette;
    if ((input.mode ?? DEFAULT_SERIES_COLOR_MODE) === "index") {
        return subjects.map((subject, index) => {
            const rule = matchingSeriesRule(subject.labels ?? {}, rules);
            if (rule)
                return ruleChoice(rule);
            if (index === 0 && widgetColor)
                return { color: widgetColor };
            return { color: seriesSlot(index, palette), slot: index % SERIES_SLOTS };
        });
    }
    const order = identityOrder(subjects);
    const choices = new Array(subjects.length);
    const taken = new Set();
    // Authored rules and well-known roles first. A role reserves its slot so that hashed series keep off it.
    for (const { index } of order) {
        const labels = subjects[index].labels ?? {};
        const rule = matchingSeriesRule(labels, rules);
        if (rule) {
            choices[index] = ruleChoice(rule);
            if (rule.role)
                taken.add(SERIES_ROLE_SLOT[rule.role] - 1);
            continue;
        }
        const role = !palette ? wellKnownSeriesRole(labels) : undefined;
        if (role) {
            choices[index] = roleChoice(role);
            taken.add(SERIES_ROLE_SLOT[role] - 1);
        }
    }
    // The widget colour applies only when the widget draws one series, and only where nothing above names it.
    if (widgetColor && subjects.length === 1 && choices[0] === undefined)
        choices[0] = { color: widgetColor };
    // Series with no identity take slot 0 before any hashed series is placed, so hashed series step around it.
    for (const { index } of order) {
        if (choices[index] || !isGenericSeries(subjects[index]))
            continue;
        choices[index] = { color: seriesSlot(0, palette), slot: 0 };
        taken.add(0);
    }
    for (const { index, identity } of order) {
        if (choices[index])
            continue;
        const home = identitySlot(identity);
        let slot = home;
        for (let step = 0; step < SERIES_SLOTS && taken.has(slot); step++)
            slot = (slot + 1) % SERIES_SLOTS;
        // Every slot is taken: repeat the home slot rather than the next one, so the repeat is still this series' own.
        if (taken.has(slot))
            slot = home;
        taken.add(slot);
        choices[index] = { color: seriesSlot(slot, palette), slot };
    }
    return choices;
}
/**
 * The colour of every series in a result, in result order. Renderers call this with the whole result, never a
 * zoomed, filtered or truncated slice, so hiding or zooming a series cannot recolour the others.
 * `rules` replaces the widget's options.seriesColors; rich metrics passes the rules from its plugin configuration.
 */
export function widgetSeriesColors(series, widget, rules) {
    return assignSeriesColors(series, { mode: widget.options?.seriesColorMode, rules: rules ?? widget.options?.seriesColors, palette: widget.options?.palette, widgetColor: widget.color });
}
