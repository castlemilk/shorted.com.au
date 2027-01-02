/** A chart's place on the page until its code has come. `tall` is about what the chart takes, so that little moves. */
export const FlowWait = ({ tall }: { tall?: number }) => (
  <div className="sh-card sh-flow-wait" style={{ minHeight: tall }} role="status" aria-busy aria-label="Loading the flow chart" />
);
