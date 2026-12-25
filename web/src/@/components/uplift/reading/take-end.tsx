import { fmtDate, loadTakeRelated } from "~/@/components/news/take-related-data";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { stockTabHref } from "~/@/lib/stocks/stock-tabs";
import { ButtonLink, RowList, Section, TextLink } from "../primitives";
import { StockLogo } from "../stock-logo";
import { Mood } from "./news-parts";

/** After a story: its stock, that stock's news and the site's other stories on it. */
export async function TakeEnd({
  stockCode,
  excludeSlug,
}: {
  stockCode: string;
  excludeSlug: string;
}) {
  const { stock, recentNews, otherTakes } = await loadTakeRelated(stockCode, excludeSlug);
  const short = stock?.percentageShorted;

  return (
    <>
      <Section id="about-stock" title={`About ${stockCode}`}>
        {stock ? (
          <div className="sh-card sh-rd-top">
            <div className="sh-rd-top-head">
              <span className="sh-iconcell">
                <StockLogo code={stockCode} size={44} />
                <span>
                  <b>{stock.name || stockCode}</b>
                  <br />
                  <span className="sh-muted">{industryLabel(stock.industry) || "–"}</span>
                </span>
              </span>
              <span className="sh-rd-price">
                {typeof short === "number" && Number.isFinite(short) ? `${short.toFixed(2)}%` : "–"}
              </span>
            </div>
            <p className="sh-actions">
              <ButtonLink href={`/shorts/${stockCode}`} iconRight="arrow-right">
                See full position
              </ButtonLink>
            </p>
          </div>
        ) : (
          <p>Short-interest profile for {stockCode} is currently unavailable.</p>
        )}
      </Section>

      <Section id="stock-news" title={`More on ${stockCode}`}>
        {recentNews.length > 0 ? (
          <ul className="sh-rows" aria-label={`News about ${stockCode}`}>
            {recentNews.map((article) => {
              const href = safeExternalHref(article.url);
              return (
                <li key={article.id} className="sh-rows-item">
                  <span className="sh-rows-main">
                    {href ? (
                      <a
                        className="sh-rows-title"
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {article.headline}
                      </a>
                    ) : (
                      <span className="sh-rows-title">{article.headline}</span>
                    )}
                    <span className="sh-rows-meta sh-rd-wire-meta">
                      <span>{article.source}</span>
                      <span>{fmtDate(article.publishedAt)}</span>
                      {article.isPriceSensitive && <b>Price sensitive</b>}
                      {article.sentiment && <Mood sentiment={article.sentiment} />}
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p>No recent articles indexed for {stockCode}.</p>
        )}
        {stock && (
          <p>
            <TextLink href={stockTabHref(stockCode, "news")}>All {stockCode} news</TextLink>
          </p>
        )}
      </Section>

      {otherTakes.length > 0 && (
        <Section id="other-takes" title={`More Shorted Takes on ${stockCode}`}>
          <RowList
            label={`More stories on ${stockCode}`}
            rows={otherTakes.map((other) => ({
              key: other.id,
              href: `/news/${other.slug}`,
              title: other.headline,
              meta: fmtDate(other.publishedAt),
            }))}
          />
        </Section>
      )}
    </>
  );
}
