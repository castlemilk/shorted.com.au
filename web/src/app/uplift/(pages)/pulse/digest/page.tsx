import type { ReactNode } from "react";
import "~/styles/uplift/markets.css";
import "~/styles/uplift/tools2.css";
import { loadDigest } from "~/app/pulse/digest/load-digest";
import { metadata as current } from "~/app/pulse/digest/page";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { BreadcrumbListSchema } from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { fixed, shortDate, signed } from "~/@/components/uplift/format";
import { AlertLink } from "~/@/components/uplift/markets/alert-link";
import { DigestCopy } from "~/@/components/uplift/markets/digest-copy";
import { buildEmbedSnippet } from "~/@/lib/embed/snippet";
import { SecurityCell } from "~/@/components/uplift/markets/security-cell";
import { BarList } from "~/@/components/uplift/page/bar-list";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { FigureStrip, type Figure } from "~/@/components/uplift/figure-strip";
import {
  ButtonLink,
  Delta,
  RowList,
  Section,
  SectorIcon,
  TextLink,
} from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { asicDate } from "~/@/lib/uplift/asic-date";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/pulse/digest` in the uplift. The current one is app/pulse/digest/page.tsx. */

export const metadata = withShareImage(current, { alt: "Weekly ASX Short-Squeeze & Flow Digest" });

// As app/pulse/digest/page.tsx.
export const revalidate = 1800;

export default async function PulseDigestPage() {
  const { digest, squeezeTop, raisingsTop, lastUpdated } = await loadDigest();
  const asOf = asicDate(digest.asOfDate);
  const [build, cover, squeeze, sector] = [
    digest.topBuilders[0],
    digest.topCovering[0],
    digest.topSqueeze[0],
    digest.topSectors[0],
  ];
  const figures: Figure[] = [
    ...(build
      ? [
          {
            label: "Biggest build",
            value: signed(build.change, 2),
            unit: "pp",
            stock: { code: build.productCode, name: build.name },
            sub: `To ${fixed(build.latestShortPosition, 2)}% short`,
            href: `/shorts/${build.productCode}`,
          },
        ]
      : []),
    ...(cover
      ? [
          {
            label: "Biggest cover",
            value: signed(cover.change, 2),
            unit: "pp",
            stock: { code: cover.productCode, name: cover.name },
            sub: `To ${fixed(cover.latestShortPosition, 2)}% short`,
            href: `/shorts/${cover.productCode}`,
          },
        ]
      : []),
    ...(squeeze
      ? [
          {
            label: "Highest squeeze score",
            value: squeeze.squeezeScore.toFixed(0),
            unit: "/ 100",
            stock: { code: squeeze.code, name: squeeze.name },
            sub: `${fixed(squeeze.shortPct, 2)}% short${
              squeeze.daysToCover > 0 ? `, ${squeeze.daysToCover.toFixed(1)} days to cover` : ""
            }`,
            href: `/shorts/${squeeze.code}/short-interest`,
          },
        ]
      : []),
    ...(sector
      ? [
          {
            label: "Most shorted sector",
            value: fixed(sector.avgShortPercent, 2),
            unit: "%",
            industry: sector.name,
            sub: `Average of ${sector.stockCount} stocks`,
          },
        ]
      : []),
  ];

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Market Pulse", url: `${siteConfig.url}/pulse` },
          { name: "Weekly Digest", url: `${siteConfig.url}/pulse/digest` },
        ]}
      />
      <LLMMeta
        title={`ASX Short-Squeeze & Flow Digest${asOf ? ` (${asOf})` : ""}`}
        description="Weekly summary of ASX short-interest increases, reductions, crowded squeeze battlegrounds, and sector concentration from official ASIC data."
        keywords={[
          "ASX short squeeze digest",
          "weekly ASX short interest",
          "ASIC short positions summary",
        ]}
        dataSource="ASIC"
        dataFrequency="daily"
        lastUpdated={asOf ? lastUpdated : undefined}
      />

      <PageHead
        crumbs={[{ label: "Pulse", href: "/pulse" }, { label: "Weekly digest" }]}
        kicker={`Weekly briefing${asOf ? `, ASIC as of ${shortDate(asOf, true)}` : ""}`}
        title="ASX short-squeeze and flow digest"
        lead="The five largest ASX short-position increases, five largest reductions, high days-to-cover squeeze setups, and sector averages from official ASIC reports."
        actions={
          <>
            {asOf && (
              <DigestCopy
                markdown={digest.markdownSummary}
                embed={buildEmbedSnippet({ kind: "pulse" }).html}
              />
            )}
            <a className="sh-btn sh-btn--secondary sh-btn--md" href="/pulse/rss.xml">
              RSS
            </a>
            <ButtonLink href="/calculators?tab=dislocation" icon="calculator">
              Dislocation matrix
            </ButtonLink>
          </>
        }
      />

      {figures.length > 0 && <FigureStrip label="Weekly digest highlights" items={figures} />}

      <div className="sh-cols">
        <Movers id="building" title="Short building" sub="The five largest increases." rows={digest.topBuilders} />
        <Movers id="covering" title="Short covering" sub="The five largest reductions." rows={digest.topCovering} />
      </div>

      <Section
        id="squeeze-watch"
        title="Crowded squeeze watch"
        sub="High short interest in stocks that take days of trading to leave."
        action={{ href: "/battlegrounds", label: "Battlegrounds" }}
      >
        <Listed rows={digest.topSqueeze}>
          <table className="sh-table">
            <caption>Change in short interest is over 4 weeks. The score is out of 100.</caption>
            <thead>
              <tr>
                <th scope="col">Stock</th>
                <th scope="col" className="is-num">
                  Score
                </th>
                <th scope="col" className="is-num">
                  Short
                </th>
                <th scope="col" className="is-num is-wide">
                  Change
                </th>
                <th scope="col" className="is-num">
                  Days to cover
                </th>
              </tr>
            </thead>
            <tbody>
              {digest.topSqueeze.map((row) => (
                <tr key={row.code}>
                  <th scope="row">
                    <SecurityCell code={row.code} name={row.name} tab="short-interest" />
                  </th>
                  <td className="is-num">{row.squeezeScore.toFixed(0)}</td>
                  <td className="is-num">
                    {fixed(row.shortPct, 2)}%
                    <span className="sh-toplist-moved">
                      <Delta value={row.shortPctChange4w} decimals={1} />
                    </span>
                  </td>
                  <td className="is-num is-wide">
                    <Delta value={row.shortPctChange4w} decimals={1} />
                  </td>
                  <td className="is-num">{row.daysToCover > 0 ? fixed(row.daysToCover, 1) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Listed>
      </Section>

      {digest.topSectors.length > 0 && (
        <Section
          id="sectors"
          title="Sector short concentration"
          sub="Average short interest across each sector’s stocks."
          action={{ href: "/industry", label: "All industries" }}
        >
          <div className="sh-card sh-t2-bars">
            <BarList
              label="Average short interest by sector"
              items={digest.topSectors.map(({ name, avgShortPercent, stockCount }) => ({
                key: name,
                name: (
                  <>
                    <SectorIcon industry={name} size={20} />
                    <span>
                      {name} <span className="sh-muted">({stockCount} stocks)</span>
                    </span>
                  </>
                ),
                value: avgShortPercent,
                text: `${fixed(avgShortPercent, 2)}%`,
              }))}
            />
          </div>
        </Section>
      )}

      {(squeezeTop.length > 0 || raisingsTop.length > 0) && (
        <div className="sh-cols">
          {squeezeTop.length > 0 && (
            <Section
              id="cover-watch"
              title="Most days to cover"
              action={{ href: "/squeeze-radar", label: "Full radar" }}
            >
              <RowList
                label="Stocks with the most days to cover"
                rows={squeezeTop.map((row) => ({
                  key: row.stockCode,
                  title: row.stockCode,
                  href: `/shorts/${row.stockCode}`,
                  meta: row.companyName,
                  trail: (
                    <span className="sh-num">
                      {row.daysToCover !== null ? `${row.daysToCover.toFixed(1)} days` : "–"},{" "}
                      {row.shortPercent.toFixed(1)}% short
                    </span>
                  ),
                }))}
              />
            </Section>
          )}
          {raisingsTop.length > 0 && (
            <Section
              id="raisings"
              title="Recent capital raisings"
              action={{ href: "/capital-raisings", label: "All raisings" }}
            >
              <RowList
                label="Recent ASX capital raisings"
                rows={raisingsTop.map((row, index) => {
                  const href = safeExternalHref(row.sourceUrl);
                  return {
                    key: `${row.stockCode}-${row.announcementDate}-${index}`,
                    title: row.stockCode,
                    href: `/shorts/${row.stockCode}`,
                    meta: href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer">
                        {row.headline}
                      </a>
                    ) : (
                      row.headline
                    ),
                    trail: (
                      <span className="sh-num">
                        {shortDate(row.announcementDate)}
                        {row.shortPercent !== null && `, ${row.shortPercent.toFixed(1)}% short`}
                      </span>
                    ),
                  };
                })}
              />
            </Section>
          )}
        </div>
      )}

      <div className="sh-kept">
        <DigestSubscribeStrip context="digest" />
      </div>

      <p className="sh-section-sub">
        Source: ASIC daily aggregate short-position reports (T+4 reporting delay)
        {asOf ? `, as of ${shortDate(asOf, true)}` : ""}. General market information only, not financial advice. See the{" "}
        <TextLink href="/methodology">methodology</TextLink> and the{" "}
        <TextLink href="/disclaimer#report-corrections">corrections policy</TextLink>.
      </p>
    </main>
  );
}

/** A table with no rows says so: headings over nothing read as "none this week". */
function Listed({ rows, children }: { rows: readonly unknown[]; children: ReactNode }) {
  return (
    <div className="sh-table-wrap">
      {rows.length > 0 ? children : <p className="sh-table-none">These figures did not load. Please try again shortly.</p>}
    </div>
  );
}

function Movers({
  id,
  title,
  sub,
  rows,
}: {
  id: string;
  title: string;
  sub: string;
  rows: readonly { productCode: string; name: string; latestShortPosition: number; change: number }[];
}) {
  return (
    <Section id={id} title={title} sub={sub}>
      <Listed rows={rows}>
        <table className="sh-table">
          <thead>
            <tr>
              <th scope="col">Stock</th>
              <th scope="col" className="is-num">
                Short
              </th>
              <th scope="col" className="is-num">
                Change
              </th>
              <th scope="col">
                <span className="sh-visually-hidden">Alert</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ productCode, name, latestShortPosition, change }) => (
              <tr key={productCode}>
                <th scope="row">
                  <SecurityCell code={productCode} name={name} />
                </th>
                <td className="is-num">{fixed(latestShortPosition, 2)}%</td>
                <td className="is-num">
                  <Delta value={change} />
                </td>
                <td className="is-num">
                  <AlertLink
                    href={`/alerts?stock=${encodeURIComponent(productCode)}`}
                    label={`Set alert for ${productCode}`}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Listed>
    </Section>
  );
}
