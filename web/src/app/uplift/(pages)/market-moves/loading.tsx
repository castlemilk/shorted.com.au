import "~/styles/uplift/ideas.css";

/** The page's frame while a cold visit loads, as app/market-moves/loading.tsx. */
export default function MarketMovesLoading() {
  return (
    <div
      id="content"
      className="sh-page sh-page--flat"
      role="status"
      aria-busy="true"
      aria-label="Loading market moves"
    >
      <span className="sh-skel sh-skel--title" />
      <span className="sh-skel sh-skel--line" />
      <span className="sh-skel sh-skel--card" />
    </div>
  );
}
