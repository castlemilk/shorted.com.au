import "~/styles/uplift/tools2.css";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getScanResults } from "~/app/actions/getScanResults";
import { metadata as current } from "~/app/scans/page";
import {
  BreadcrumbListSchema,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { fixed, shortDate } from "~/@/components/uplift/format";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, TextLink } from "~/@/components/uplift/primitives";
import { StockLogo } from "~/@/components/uplift/stock-logo";
import { siteConfig } from "~/@/config/site";
import { SCANS } from "~/@/lib/scans/registry";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/scans` in the uplift. The current one is app/scans/page.tsx. */

export const metadata = withShareImage(current, { alt: "ASX Short Interest Scans" });

// As app/scans/page.tsx.
export const revalidate = 21600;

export default async function ScansPage() {
  const scans = Object.values(SCANS);
  // Each scan's own page reads the same results, cached for an hour.
  const results = await Promise.all(scans.map(({ slug }) => getScanResults(slug)));
  const asOf = results.find((result) => result?.asOfDate)?.asOfDate;
  // A failed read at runtime: cache the hub without its counts for a minute.
  if (results.some((result) => result === null)) await bailOnEmptyRender();

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Scans", url: `${siteConfig.url}/scans` },
        ]}
      />
      <ItemListStructuredData
        name="ASX Short Interest Scans"
        description="Daily short-selling scans over every ASX stock, from official ASIC data."
        items={scans.map((scan) => ({
          name: scan.h1,
          url: `${siteConfig.url}/scans/${scan.slug}`,
          description: scan.dek,
        }))}
      />
      <PageHead
        kicker="Scans"
        title="ASX short interest scans"
        lead={
          <>
            Fixed daily scans over every ASX stock’s official ASIC short position: who is being shorted,
            who is being covered, and where the squeeze fuel sits.
            {asOf && (
              <>
                {" "}
                Short positions as of <time dateTime={asOf}>{shortDate(asOf, true)}</time>, published
                four trading days later.
              </>
            )}
          </>
        }
        actions={
          <>
            <ButtonLink href="/screener" icon="filter">
              Screener
            </ButtonLink>
            <ButtonLink href="/themes" icon="grid">
              By theme
            </ButtonLink>
          </>
        }
      />

      <ul className="sh-t2-tiles" aria-label="Available scans">
        {scans.map((scan, index) => {
          const result = results[index];
          return (
            <li key={scan.slug}>
              <h2>
                <TextLink href={`/scans/${scan.slug}`}>{scan.h1}</TextLink>
              </h2>
              <p>{scan.dek}</p>
              {result && (
                <div className="sh-t2-tile-foot">
                  <span>
                    <b className="sh-num">{result.totalCount}</b>{" "}
                    {result.totalCount === 1 ? "stock" : "stocks"}
                  </span>
                  {result.rows.length > 0 && (
                    <span className="sh-t2-tile-codes">
                      {result.rows.slice(0, 3).map(({ code, shortPct }) => (
                        <span key={code}>
                          <StockLogo code={code} size={20} />
                          <b>{code}</b>
                          <span className="sh-num">{fixed(shortPct, 1)}%</span>
                        </span>
                      ))}
                    </span>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <p className="sh-section-sub">
        All scans recompute daily from ASIC short position reports, equities only. For a curated basket
        instead of a rule (lithium, uranium, the magnet stocks), browse{" "}
        <TextLink href="/themes">by theme</TextLink>; for ad hoc filters, use the{" "}
        <TextLink href="/screener">screener</TextLink>. See also{" "}
        <TextLink href="/top">most shorted ASX stocks</TextLink>,{" "}
        <TextLink href="/battlegrounds">short squeeze candidates</TextLink> and{" "}
        <TextLink href="/statistics">market-wide statistics</TextLink>.
      </p>
    </main>
  );
}
