import Link from "next/link";
import {
  beatFromByline,
  fmtTakeDate,
  sentimentText,
  type TakeLike,
} from "~/@/components/news/masthead/shared";
import type { NewsCardArticle } from "~/@/components/news/news-card";
import { editorialThumbnailUrl } from "~/@/lib/editorial-art";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { getTopShortsSummary } from "~/app/actions/getTopShorts";
import { fixed } from "../format";
import { Kicker } from "../primitives";
import { Frame, LeadCard } from "./cards";

/** What the classifier made of a headline, in words. */
export function Mood({ sentiment }: { sentiment?: string }) {
  const { label } = sentimentText(sentiment);
  return <span className={`sh-rd-mood--${label.toLowerCase()}`}>{label}</span>;
}

/** The six most shorted stocks now. Left out when they did not load. */
export async function MostShortedNow() {
  const answer = await getTopShortsSummary("3m", 6).catch(() => undefined);
  const stocks = (answer?.timeSeries ?? []).filter(({ productCode }) => productCode).slice(0, 6);
  if (stocks.length === 0) return null;
  return (
    <div className="sh-rd-ticker">
      <span>Most shorted</span>
      {stocks.map(({ productCode, latestShortPosition }) => (
        <Link
          key={productCode}
          href={`/shorts/${productCode}`}
          prefetch={false}
          className="sh-rd-pill"
        >
          <b className="sh-num">{productCode}</b>
          <span className="sh-num">{fixed(latestShortPosition, 1)}%</span>
        </Link>
      ))}
    </div>
  );
}

const stampOf = (take: TakeLike) => (take.stockCode ? take.stockCode : "Take");

/** The newest of the site's own stories. */
export function LeadTake({ take }: { take: TakeLike }) {
  return (
    <LeadCard
      id="lead-story"
      href={`/news/${take.slug}`}
      kicker={beatFromByline(take.byline) ?? "Latest"}
      title={take.headline}
      text={take.standfirst}
      cover={take.heroImageUrl}
      stamp={stampOf(take)}
      foot={
        <>
          {take.byline && <span>{take.byline}</span>}
          <span>{fmtTakeDate(take.publishedAt)}</span>
          <Mood sentiment={take.sentiment} />
          {take.heroCaption && <span>Picture: {take.heroCaption}</span>}
          {take.heroCredit && <span>{take.heroCredit}</span>}
        </>
      }
    />
  );
}

/** The site's other recent stories, one for each stock. */
export function TakeRows({ takes }: { takes: readonly TakeLike[] }) {
  return (
    <ul className="sh-rd-stories">
      {takes.map((take) => {
        const beat = beatFromByline(take.byline);
        return (
          <li key={take.id} className="sh-rd-story-row">
            <div>
              {beat && <Kicker>{beat}</Kicker>}
              <h3>
                <Link href={`/news/${take.slug}`} prefetch={false} className="sh-rd-link">
                  {take.headline}
                </Link>
              </h3>
              {take.standfirst && <p className="sh-rd-clamp">{take.standfirst}</p>}
              <p>{fmtTakeDate(take.publishedAt)}</p>
            </div>
            <Frame
              src={take.heroImageUrl ? editorialThumbnailUrl(take.heroImageUrl) : null}
              stamp={stampOf(take)}
              sizes="168px"
            />
          </li>
        );
      })}
    </ul>
  );
}

const timeOf = (iso: string): string => {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleTimeString("en-AU", {
        timeZone: "Australia/Sydney",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      });
};

/** Other publishers' headlines, by day. */
export function Wire({ groups }: { groups: Record<string, Omit<NewsCardArticle, "summary">[]> }) {
  return (
    <div className="sh-rd-wire">
      {Object.entries(groups).map(([day, articles]) => (
        <section key={day}>
          <h3>{day}</h3>
          <ul>
            {articles.map((article) => {
              const href = safeExternalHref(article.url);
              const others = (article.syndicationCount ?? 1) - 1;
              return (
                <li key={article.id}>
                  <time dateTime={article.publishedAt}>{timeOf(article.publishedAt)}</time>
                  <div>
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer">
                        {article.headline}
                      </a>
                    ) : (
                      <span className="is-plain">{article.headline}</span>
                    )}
                    <div className="sh-rd-wire-meta">
                      <span>{article.source}</span>
                      {others > 0 && (
                        <span
                          title={
                            article.syndicatedSources?.length
                              ? `Also covered by ${article.syndicatedSources.join(", ")}`
                              : undefined
                          }
                        >
                          and {others} more
                        </span>
                      )}
                      {article.isPriceSensitive && <b>Price sensitive</b>}
                      <Mood sentiment={article.sentiment} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

const DESKS = [
  { href: "/squeeze-radar", label: "Squeeze radar" },
  { href: "/capital-raisings", label: "Capital raisings" },
  { href: "/short-flow", label: "T+1 short flow" },
  { href: "/cash-runway", label: "Cash runway" },
  { href: "/reports", label: "Weekly and monthly reports" },
  { href: "/blog", label: "Blog and analysis" },
] as const;

export function Desks() {
  return (
    <nav aria-label="Explore Shorted data desks">
      <ul className="sh-rd-pills">
        {DESKS.map(({ href, label }) => (
          <li key={href}>
            <Link href={href} prefetch={false} className="sh-rd-pill">
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
