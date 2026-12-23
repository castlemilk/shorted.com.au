/** The page's frame while a cold visit loads, as app/strategies/loading.tsx. */
export default function StrategiesLoading() {
  return (
    <div
      id="content"
      className="sh-page sh-page--flat"
      role="status"
      aria-busy="true"
      aria-label="Loading"
    >
      <span className="sh-skel sh-skel--title" />
      <span className="sh-skel sh-skel--line" />
      <span className="sh-skel sh-skel--card" />
      <span className="sh-visually-hidden">Loading the strategies</span>
    </div>
  );
}
