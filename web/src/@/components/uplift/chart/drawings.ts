export type PaneId = "price" | "short";
export type DrawTool = "cursor" | "measure" | "level" | "trend";

interface Spot {
  t: number;
  value: number;
}

/** A line the reader drew. Kept while the page is open, never sent anywhere. */
export type Drawing =
  | { type: "level"; pane: PaneId; value: number }
  | { type: "trend"; pane: PaneId; from: Spot; to: Spot };
