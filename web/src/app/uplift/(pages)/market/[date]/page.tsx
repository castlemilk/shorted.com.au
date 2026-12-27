import "~/styles/uplift/markets.css";
import { getMarketByDate } from "~/app/actions/market/getMarketByDate";
import { generateMetadata as current } from "~/app/market/[date]/page";
import {
  DateDatasetStructuredData,
  formatDate,
  getMarketSnapshot,
  validateDate,
} from "~/app/market/[date]/snapshot";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { fixed, shortDate } from "~/@/components/uplift/format";
import { DayMoves, DayTable } from "~/@/components/uplift/markets/day-table";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { ButtonLink, Section, TextLink } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { hasStockPage } from "~/@/lib/stock-code";
import { COMPARED, dayRows } from "~/@/lib/uplift/markets";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/market/[date]` in the uplift: one day's ASIC report. */

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), { alt: "ASX Short Positions Snapshot — Shorted.com.au" });
}

// As app/market/[date]/page.tsx: made on the first visit, refreshed by the daily sync.
export const revalidate = 86400;
export const dynamicParams = true;
export function generateStaticParams(): Array<{ date: string }> {
  return [];
}

export default async function MarketDayPage({ params }: { params: Promise<{ date: string }> }) {
  const { date } = await params;
  validateDate(date);
  const data = await getMarketSnapshot(date);
  // The report before gives each row its change. Without it the page has no change column.
  const before = data.previousDate
    ? await getMarketByDate(data.previousDate, COMPARED, 0).catch(() => undefined)
    : undefined;
  const comparable = before?.stocks?.length
    ? { date: data.previousDate, stocks: before.stocks }
    : null;
  const rows = dayRows({ date, stocks: data.stocks }, comparable);
  const total = data.totalCount;
  const first = rows[0];
  const aboveTen = rows.filter(({ pct }) => pct > 10);
  const day = formatDate(date);

  return (
    <main id="content" className="sh-page sh-page--flat sh-markets">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Market", url: `${siteConfig.url}/market` },
          { name: day, url: `${siteConfig.url}/market/${date}` },
        ]}
      />
      <DateDatasetStructuredData date={date} />
      <PageHead
        crumbs={[{ label: "Markets", href: "/market" }, { label: shortDate(date, true) }]}
        title={`ASX short positions on ${spelled(date)}`}
        lead={
          <>
            Every position is as it stood on <time dateTime={date}>{day}</time>. ASIC published it
            four trading days later.
          </>
        }
        actions={<DayLinks previous={data.previousDate} next={data.nextDate} />}
      />

      <FigureStrip
        label="The report in figures"
        items={[
          {
            label: "Securities with short positions",
            value: total.toLocaleString("en-AU"),
            sub: "Shares, ETFs, debt and others",
          },
          {
            label: "Highest short position",
            value: fixed(first?.pct, 2),
            unit: "%",
            stock: first,
            ...(first && hasStockPage(first.code) ? { href: `/shorts/${first.code}` } : {}),
          },
          {
            label: "Above 10% short",
            value: String(aboveTen.length),
            sub: `Of the ${rows.length} listed here`,
            logos: aboveTen.map(({ code }) => code),
          },
          {
            label: "Securities listed here",
            value: String(rows.length),
            sub: `Of ${total.toLocaleString("en-AU")} reported`,
          },
        ]}
      />

      <Section id="day-list" title={`The ${rows.length} most shorted securities`}>
        <DayTable rows={rows} date={date} before={comparable?.date} />
      </Section>

      {comparable && <DayMoves rows={rows} before={comparable.date} />}

      <nav className="sh-actions" aria-label="Other days">
        <DayLinks previous={data.previousDate} next={data.nextDate} />
      </nav>

      <Section id="about-report" title="About this report">
        <div className="sh-prose">
          <p>
            Position date: {day}. ASIC publishes aggregated short positions with a T+4 delay. This
            snapshot includes shares, ETFs, debt and other securities with reported positive short
            positions. Their issued-product denominators differ, so percentages across instrument
            types are not directly comparable.
          </p>
          <p>
            The <TextLink href="/top">filtered top shorts list</TextLink> excludes ETFs, debt and
            other non-equity instruments, so ranks and counts can differ. Read the{" "}
            <TextLink href="/methodology">data methodology</TextLink>.
          </p>
        </div>
      </Section>

      <div className="sh-kept">
        <DigestSubscribeStrip context="market" />
      </div>
    </main>
  );
}

function DayLinks({ previous, next }: { previous?: string; next?: string }) {
  return (
    <>
      {previous && (
        <ButtonLink href={`/market/${previous}`} icon="arrow-left" title={formatDate(previous)}>
          {shortDate(previous)}
        </ButtonLink>
      )}
      <ButtonLink href="/market" icon="calendar">
        All days
      </ButtonLink>
      {next && (
        <ButtonLink href={`/market/${next}`} iconRight="arrow-right" title={formatDate(next)}>
          {shortDate(next)}
        </ButtonLink>
      )}
    </>
  );
}

/** "11 December 2026". */
const spelled = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-AU", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
