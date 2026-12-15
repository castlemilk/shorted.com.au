import { type RecordedEvent } from "./chart-kit/events.js";
/** The colour of an event's severity: its status token, or the muted ink when the event is unclassified. */
export declare function eventTone(severity: RecordedEvent["severity"]): string;
/**
 * Event markers for an SVG host, as thin ticks, never filled bands. A point event is a 1 px rule across `top` to `bottom`; an
 * interval is a 3 px bar along `top`. Only events that overlap `range` are drawn, and an interval is clipped to it, so a tick
 * never lands outside the plot. Ticks are decorative and pointer-transparent, so hit testing and density stay the host's:
 * the host's inspector lists the events at the inspected time.
 */
export declare function EventTicks<T extends RecordedEvent>({ events, x, top, bottom, range, color }: {
    events: readonly T[];
    /** Hosts with typed event categories may supply their own colour tokens. */
    color?: (event: T) => string;
    x: (timestamp: number) => number;
    top: number;
    bottom: number;
    /** The plotted time range in milliseconds. */
    range: {
        start: number;
        end: number;
    };
}): import("react").JSX.Element | null;
