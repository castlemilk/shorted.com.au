/** The Overview while it loads. The heading and the tabs are the layout's, already on screen. */
export default function StrategyLoading() {
  return (
    <div className="sh-section" role="status" aria-busy="true" aria-label="Loading">
      <span className="sh-skel sh-skel--strip" />
      <span className="sh-skel sh-skel--card" />
    </div>
  );
}
