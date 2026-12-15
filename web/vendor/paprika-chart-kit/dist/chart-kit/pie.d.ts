import { type PieArcDatum } from "d3-shape";
/** Preserves caller order. Scaling first keeps relative shares finite even when the raw sum would overflow. */
export declare function pieLayout<T>(items: T[], read: (item: T) => number, outerRadius: number, innerRadius: number): {
    slices: PieArcDatum<T>[];
    path: import("d3-shape").Arc<any, PieArcDatum<T>>;
    weight: (value: number) => number;
    total: number;
};
export declare function PieShadow({ id }: {
    id: string;
}): import("react").JSX.Element;
/** Animate only the visible mark. The transparent path keeps the pointer target stationary. */
export declare function PieSlice({ slice, path, fill, active, dimmed, lift, shadowId, stroke, transition }: {
    slice: Pick<PieArcDatum<unknown>, "startAngle" | "endAngle">;
    path: string;
    fill: string;
    active: boolean;
    dimmed: boolean;
    lift?: number;
    shadowId?: string;
    stroke?: string;
    transition?: string;
}): import("react").JSX.Element;
