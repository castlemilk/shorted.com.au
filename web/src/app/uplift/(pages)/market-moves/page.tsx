import "~/styles/uplift/tools2.css";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getMarketMovesFeed } from "~/app/actions/market-moves/getMarketMoves";
import { MarketMovesList } from "~/@/components/market-moves/market-moves-list";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { siteConfig } from "~/@/config/site";
import { formatMarketDate } from "~/@/lib/market-moves/format";
import { groupMarketMovesByDate } from "~/@/lib/market-moves/view";

/** `/market-moves` in the uplift. The current one is app/market-moves/page.tsx, and each move is its card. */
export { metadata } from "~/app/market-moves/page";

// As app/market-moves/page.tsx: the API revalidates this path after each post.
export const revalidate = 1800;

export default async function MarketMovesPage() {
  const moves = await getMarketMovesFeed();
  // Unread is not empty: see the current page.
  if (moves === undefined) await bailOnEmptyRender();
  const groups = moves ? groupMarketMovesByDate(moves) : [];

  return (
    <main id="content" className="sh-page sh-page--flat sh-moves">
      {moves === undefined && <span hidden data-isr-shell="empty" />}
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Market moves", url: `${siteConfig.url}/market-moves` },
        ]}
      />
      <PageHead
        kicker="Markets"
        title="Market moves"
        lead="What moved on the ASX and why, newest first."
      />
      <p className="sh-section-sub">
        Each move is written by an AI market-moves workflow from what it observed at the time shown on the
        move, with the sources it cites. A move may be revised as the day goes on, and is marked when it
        has been. It is not financial advice.
      </p>

      {moves === undefined ? (
        <p role="status" className="sh-dnote">
          Market moves are unavailable right now. Try again in a minute.
        </p>
      ) : groups.length === 0 ? (
        <p className="sh-dnote">No market moves posted yet.</p>
      ) : (
        groups.map((group) => (
          <section
            key={group.marketDate}
            className="sh-moves-day"
            aria-labelledby={`moves-${group.marketDate}`}
          >
            <h2 id={`moves-${group.marketDate}`}>
              <time dateTime={group.marketDate}>{formatMarketDate(group.marketDate)}</time>
            </h2>
            <div className="sh-kept">
              <MarketMovesList moves={group.moves} headingLevel={3} />
            </div>
          </section>
        ))
      )}
    </main>
  );
}
