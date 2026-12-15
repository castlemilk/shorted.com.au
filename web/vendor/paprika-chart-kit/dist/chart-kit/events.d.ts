export type RecordedEvent = {
    timestamp: string;
    endTimestamp?: string;
    label: string;
    severity?: "info" | "warning" | "critical";
};
/**
 * The events a sample falls on: an interval that contains it, or a point event within `toleranceMs` of it. Critical events
 * come first, and at most three are returned, so a hover names what happened without listing the whole window.
 */
export declare function eventsAt<T extends RecordedEvent>(events: readonly T[], timestamp: number, toleranceMs: number): T[];
/** The events that overlap a range, in the order they were recorded. */
export declare function eventsInRange<T extends RecordedEvent>(events: readonly T[], start: number, end: number): T[];
/**
 * Match event starts to fixed-width buckets, using millisecond timestamps.
 * Only include events in [from, to). An omitted bucket stays empty, even when
 * a neighbour is closer to the event. Keep application fields and input order.
 */
export declare function bucketEventStarts<T extends RecordedEvent>(events: readonly T[], starts: readonly number[], { from, to, step }: {
    from: number;
    to: number;
    step: number;
}): Map<number, T[]>;
