export type Point = {
    timestamp: number;
    value: number | null;
};
type Observation = Point & {
    value: number;
};
/** JavaScript dates have a narrower valid range than finite IEEE numbers. */
export declare const validTimestamp: (value: number) => boolean;
/**
 * Min/max buckets preserve short incidents that stride sampling would miss.
 * Endpoint preservation keeps the visible time range stable during resizing.
 * An isolated observation (no observed neighbour) is kept too, because its dot is the only thing that draws it.
 * Input arrays are never mutated. Non-finite values become gaps, so a missing
 * scrape is never painted as a continuous successful measurement.
 */
export declare function downsamplePoints(input: readonly Point[], maximum?: number): Point[];
export declare const observed: (point: Point) => point is Observation;
/** Maximal runs of consecutive observed points, in order. A missing value or a gap break ends a run. */
export declare function observedRuns(points: readonly Point[]): Observation[][];
/** Bound history while retaining the latest-valid value and a missing tail. */
export declare function boundHistoryPoints(input: readonly Point[], maximum?: number): Point[];
export {};
