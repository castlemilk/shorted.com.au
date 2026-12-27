import "~/styles/uplift/markets.css";
import { notFound, redirect } from "next/navigation";
import { generateMetadata as current } from "~/app/compare/[pair]/page";
import { canonicalSlug, parsePair } from "~/app/compare/[pair]/pair-code";
import { pairView } from "~/app/compare/[pair]/pair-view";
import { loadStockOrFail } from "~/app/shorts/[stockCode]/stock-page-data";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PairChartLazy } from "~/@/components/uplift/markets/pair-chart-lazy";
import { PairFigures } from "~/@/components/uplift/markets/pair-figures";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, Icon, Section, TextLink } from "~/@/components/uplift/primitives";
import { StockLogo } from "~/@/components/uplift/stock-logo";
import { siteConfig } from "~/@/config/site";
import { formatCompanyName } from "~/@/lib/company-name";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { withShareImage } from "~/@/lib/uplift/share-image";
import { lastClose } from "~/@/lib/stocks/last-close";

/** `/compare/[pair]` in the uplift: two stocks' charts and figures side by side. */

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), { alt: "Compare ASX stocks by short interest — Shorted.com.au" });
}

// As app/compare/[pair]/page.tsx, which says why the empty list matters.
export const revalidate = 86400;
export const dynamicParams = true;
export function generateStaticParams(): Array<{ pair: string }> {
  return [];
}

export default async function PairPage({ params }: { params: Promise<{ pair: string }> }) {
  const { pair } = await params;
  const parsed = parsePair(pair);
  if (!parsed) notFound();
  const canonical = canonicalSlug(...parsed);
  if (pair !== canonical) redirect(`/compare/${canonical}`);
  const [lo, hi] = canonical.split("-vs-") as [string, string];
  // An unknown code is a 404; a failed read fails the render, so the last good page stays.
  const [stockA, stockB] = await Promise.all([loadStockOrFail(lo), loadStockOrFail(hi)]);
  const view = pairView(lo, hi, stockA, stockB);
  const { moreShorted, pctA, pctB, industryA, industryB, asOfDisplay } = view;
  const nameA = formatCompanyName(view.nameA, lo) || lo;
  const nameB = formatCompanyName(view.nameB, hi) || hi;
  const url = `${siteConfig.url}/compare/${canonical}`;
  const [higher, lower] = moreShorted === hi ? [pctB, pctA] : [pctA, pctB];

  return (
    <main id="content" className="sh-page sh-page--flat sh-markets">
      <BreadcrumbStructuredData items={view.breadcrumbItems} />
      <JsonLd data={view.webPageSchema} />
      <LLMMeta
        title={`${lo} vs ${hi} — ASX Short Interest Comparison`}
        description={`Side-by-side comparison of ASIC short positions for ${view.nameA} (${lo}) and ${view.nameB} (${hi}).`}
        keywords={[`${lo} vs ${hi}`, `${lo} short interest`, `${hi} short interest`, "ASX comparison"]}
        url={url}
        dataSource="ASIC"
        dataFrequency="daily"
        lastUpdated={view.asOfIso}
      />
      <PageHead
        crumbs={[{ label: "Compare", href: "/compare" }, { label: `${lo} vs ${hi}` }]}
        title={`${nameA} and ${nameB}`}
        mark={
          <span className="sh-mk-marks">
            <StockLogo code={lo} size={44} />
            <StockLogo code={hi} size={44} />
          </span>
        }
        lead={
          moreShorted ? (
            <>
              <b>{moreShorted}</b> is more heavily shorted: {higher.toFixed(2)}% of its shares, against{" "}
              {lower.toFixed(2)}% for {moreShorted === lo ? hi : lo}. That is a gap of{" "}
              {view.diffPct.toFixed(2)} percentage points.
            </>
          ) : (
            <>
              Both {lo} and {hi} have the same reported short interest of {pctA.toFixed(2)}%
              {asOfDisplay ? ` as of ${asOfDisplay}` : ""}.
            </>
          )
        }
        actions={
          <>
            <ButtonLink href={`/shorts/${lo}`}>{lo} page</ButtonLink>
            <ButtonLink href={`/shorts/${hi}`}>{hi} page</ButtonLink>
          </>
        }
      />

      {view.pairCaveats.length > 0 && (
        <aside className="sh-banner sh-banner--warn" aria-label="Comparison data caveats">
          <Icon name="info" />
          <div>
            <p className="sh-banner-title">Read these two with care</p>
            {view.pairCaveats.map((caveat, index) => {
              const source = safeExternalHref(caveat.sourceUrl);
              return (
                <p key={`${caveat.kind}-${index}`} className="sh-banner-body">
                  {caveat.message}
                  {source && caveat.sourceLabel && (
                    <>
                      {" "}
                      <a className="sh-lnk" href={source} target="_blank" rel="noopener noreferrer">
                        {caveat.sourceLabel}
                      </a>
                      .
                    </>
                  )}
                </p>
              );
            })}
          </div>
        </aside>
      )}

      <PairChartLazy key={canonical} codes={[lo, hi]} />

      <div className="sh-cols">
        <Section id="how-they-differ" title="How they differ">
          <PairFigures
            asOf={asOfDisplay}
            sides={[
              {
                code: lo,
                pct: pctA,
                positions: view.posA,
                industry: industryA,
                daysToCover: stockA.daysToCover,
                marketCap: stockA.marketCap,
                close: lastClose(stockA) ?? undefined,
              },
              {
                code: hi,
                pct: pctB,
                positions: view.posB,
                industry: industryB,
                daysToCover: stockB.daysToCover,
                marketCap: stockB.marketCap,
                close: lastClose(stockB) ?? undefined,
              },
            ]}
          />
        </Section>
        <Section id="reading-the-pair" title="Reading the pair">
          <div className="sh-prose">
            <p>
              Short positions for{" "}
              <TextLink href={`/shorts/${lo}`}>
                {nameA} (ASX:{lo})
              </TextLink>{" "}
              and{" "}
              <TextLink href={`/shorts/${hi}`}>
                {nameB} (ASX:{hi})
              </TextLink>
              , from official ASIC daily short position reports
              {asOfDisplay ? ` (as of ${asOfDisplay}, T+4 reporting delay)` : " (T+4 reporting delay)"}.
            </p>
            {view.sameIndustry ? (
              <p>
                Both companies sit in the {industryA} sector, making the spread a direct
                peer-positioning comparison. Industry-level short positioning may reflect broader
                sector sentiment rather than stock-specific views.
              </p>
            ) : (
              industryA &&
              industryB && (
                <p>
                  {lo} operates in {industryA} while {hi} operates in {industryB}, so sector-level
                  positioning differs.
                </p>
              )
            )}
          </div>
          <div className="sh-actions">
            {[lo, hi].map((code) => (
              <ButtonLink key={code} href={`/alerts?stock=${encodeURIComponent(code)}`} icon="alert">
                {`Set short alert on ${code}`}
              </ButtonLink>
            ))}
            <ButtonLink
              href={`/strategies/short-backtest?code=${encodeURIComponent(lo)}`}
              icon="backtest"
            >
              {`Backtest ${lo} short rules`}
            </ButtonLink>
          </div>
        </Section>
      </div>

      <div className="sh-kept">
        <DigestSubscribeStrip context="compare" stockCode={lo} />
      </div>

      <p className="sh-mk-note">
        Source: official ASIC short position reports (T+4 delay).{" "}
        <TextLink href="/methodology">Methodology</TextLink> ·{" "}
        <TextLink href="/disclaimer">Disclaimer, not financial advice</TextLink>
      </p>
    </main>
  );
}
