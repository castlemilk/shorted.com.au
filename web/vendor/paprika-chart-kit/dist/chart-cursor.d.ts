import { type ReactNode } from "react";
export interface ChartCursor {
    source: string;
    timestamp: number;
    pinned: boolean;
}
export declare function createChartCursorStore(): {
    getSnapshot: () => ChartCursor | null;
    subscribe(listener: () => void): () => void;
    publish(source: string, timestamp: number, pinned?: boolean): void;
    clear(source: string): void;
};
export declare function ChartCursorProvider({ children }: {
    children: ReactNode;
}): import("react").JSX.Element;
/** Publishing does not subscribe a tooltip to other charts' pointer movements. */
export declare function useChartCursorPublisher(): {
    getSnapshot: () => ChartCursor | null;
    subscribe(listener: () => void): () => void;
    publish(source: string, timestamp: number, pinned?: boolean): void;
    clear(source: string): void;
};
export declare function useChartCursor(): ChartCursor | null;
