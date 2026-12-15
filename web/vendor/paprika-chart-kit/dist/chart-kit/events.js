const SEVERITY_ORDER = { critical: 0, warning: 1, info: 2 };
const eventStart = (event) => Date.parse(event.timestamp);
const eventFinish = (event) => event.endTimestamp ? Date.parse(event.endTimestamp) : eventStart(event);
/**
 * The events a sample falls on: an interval that contains it, or a point event within `toleranceMs` of it. Critical events
 * come first, and at most three are returned, so a hover names what happened without listing the whole window.
 */
export function eventsAt(events, timestamp, toleranceMs) {
    return events
        .filter(event => {
        const start = eventStart(event), finish = eventFinish(event);
        if (!Number.isFinite(start))
            return false;
        return finish > start ? timestamp >= start && timestamp <= finish : Math.abs(timestamp - start) <= toleranceMs;
    })
        .sort((a, b) => (SEVERITY_ORDER[a.severity ?? ""] ?? 3) - (SEVERITY_ORDER[b.severity ?? ""] ?? 3))
        .slice(0, 3);
}
/** The events that overlap a range, in the order they were recorded. */
export function eventsInRange(events, start, end) {
    return events.filter(event => Number.isFinite(eventStart(event)) && eventStart(event) <= end && eventFinish(event) >= start);
}
/**
 * Match event starts to fixed-width buckets, using millisecond timestamps.
 * Only include events in [from, to). An omitted bucket stays empty, even when
 * a neighbour is closer to the event. Keep application fields and input order.
 */
export function bucketEventStarts(events, starts, { from, to, step }) {
    const groups = new Map();
    if (!(from < to) || !starts.length || !(step > 0) || !Number.isFinite(step))
        return groups;
    const indices = new Map(starts.map((stamp, index) => [stamp, index]));
    const first = starts[0];
    for (const event of events) {
        const stamp = eventStart(event);
        if (!(stamp >= from && stamp < to))
            continue;
        const index = indices.get(first + Math.floor((stamp - first) / step) * step);
        if (index === undefined)
            continue;
        const group = groups.get(index);
        if (group)
            group.push(event);
        else
            groups.set(index, [event]);
    }
    return groups;
}
