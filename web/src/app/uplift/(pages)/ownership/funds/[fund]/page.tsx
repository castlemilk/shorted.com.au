import Link from "next/link";
import { notFound } from "next/navigation";
import { bailOnEmptyRender } from "~/app/actions/config";
import {
  compareFundSnapshots,
  loadFundPortfolio,
  resolveChangeSelection,
  resolveFundSelection,
} from "~/app/actions/ownershipFunds";
import { FundChangesTable } from "~/@/components/ownership/funds/fund-changes-table";
import {
  FUND_TAB_LABELS,
  defaultPair,
  fundKeyFromSegment,
  fundKindLabel,
  fundLabel,
  type FundPortfolio,
} from "~/@/components/ownership/funds/fund-model";
import { FundPortfolioMap } from "~/@/components/ownership/funds/fund-portfolio-map";
import { FundRail } from "~/@/components/ownership/funds/fund-rail";
import { SectorConcentration } from "~/@/components/ownership/funds/sector-concentration";
import { UrlTabs } from "~/@/components/ownership/funds/url-tabs";
import { HolderLogo } from "~/@/components/ownership/workspace/holder-logo";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Bench } from "~/@/components/uplift/people/bench";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { TextLink } from "~/@/components/uplift/primitives";
import { formatDate, formatPct } from "~/@/lib/fundamentals/format";
import { isInstitutionSlug } from "~/@/lib/ownership/kinds";
import { readFund } from "~/@/lib/ownership/read-fund";
import { safeExternalHref } from "~/@/lib/safe-external-href";

/** `/ownership/funds/[fund]` in the uplift. The current one is app/ownership/funds/[fund]/page.tsx. */
export { generateMetadata } from "~/app/ownership/funds/[fund]/page";

export const revalidate = 86400;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it. */
export function generateStaticParams(): Array<{ fund: string }> {
  return [];
}

const UNREAD = { ok: false, error: "", from: "", to: "", sourceFrom: "", sourceTo: "", rows: [] };

export default async function FundPage({ params }: { params: Promise<{ fund: string }> }) {
  const key = fundKeyFromSegment((await params).fund);
  // A malformed address is the site's 404; a key the record does not hold is this section's own answer.
  if (key === "") notFound();
  const { fund, missing } = await readFund(key);
  if (!fund) {
    if (!missing) await bailOnEmptyRender();
    return (
      <main id="content" className="sh-page sh-page--flat">
        <PageHead
          crumbs={[
            { label: "Ownership", href: "/ownership" },
            { label: "Funds", href: "/ownership/funds" },
            { label: missing ? key : "Fund portfolio" },
          ]}
          kicker="Ownership"
          title={missing ? `No tracked fund named ${key}.` : "Fund portfolio"}
          lead={
            missing
              ? undefined
              : "This fund could not be read just now. Nothing here is missing from the record: this is our end."
          }
        />
        <p>
          <TextLink href="/ownership/funds">Browse the funds</TextLink>
        </p>
      </main>
    );
  }

  const { from, to } = defaultPair(fund.snapshotDates);
  // One that failed is the Changes tab's own line; the page is kept as usual.
  const comparison = from !== "" && to !== "" ? await compareFundSnapshots({ fundKey: fund.key, from, to }) : UNREAD;
  const label = fundLabel(fund);

  return (
    <main id="content" className="sh-page sh-page--flat" data-public-document="ownership-fund-detail-v1">
      <PageHead
        crumbs={[
          { label: "Ownership", href: "/ownership" },
          { label: "Funds", href: "/ownership/funds" },
          { label },
        ]}
        kicker={label === fund.name ? fundKindLabel(fund) : label}
        title={fund.name}
        mark={<HolderLogo name={fund.institutionName} kind="" holderKey={fund.institutionSlug} size={28} />}
        lead={
          <>
            Managed by <Manager fund={fund} /> · {fundKindLabel(fund)} · AUD
          </>
        }
      />
      <FigureStrip
        label="Summary"
        items={[
          { label: "Reported equities", value: fund.holdingsTotal },
          { label: "In top 10", value: formatPct(fund.top10Pct, { digits: 1 }) },
          { label: "Holdings as at", value: formatDate(fund.asAt) || "n/a" },
        ]}
      />
      <p className="sh-people-note">Source-reported weights · Equity holdings shown · Cash excluded</p>

      <Bench
        inspector={
          <>
            <div className="sh-fund-sectors mb-8">
              <SectorConcentration sectors={fund.sectorWeights} />
            </div>
            <FundRail
              resolve={resolveFundSelection}
              changes={resolveChangeSelection}
              defaults={{ from, to }}
              emptyText="Select a holding to inspect its weight."
            />
          </>
        }
      >
        <UrlTabs
          label="Fund sections"
          defaultTab="portfolio"
          tabs={[
            {
              id: "portfolio",
              label: FUND_TAB_LABELS.portfolio,
              panel: <FundPortfolioMap portfolio={fund} loadPortfolio={loadFundPortfolio} />,
            },
            {
              id: "changes",
              label: FUND_TAB_LABELS.changes,
              panel: (
                <FundChangesTable
                  funds={[{ key: fund.key, ticker: fund.ticker, name: fund.name }]}
                  defaults={{ fund: fund.key, from, to }}
                  defaultDates={fund.snapshotDates}
                  initial={comparison}
                  loadPortfolio={loadFundPortfolio}
                  compare={compareFundSnapshots}
                />
              ),
            },
            { id: "sources", label: FUND_TAB_LABELS.sources, panel: <FundSources fund={fund} /> },
          ]}
        />
      </Bench>
    </main>
  );
}

function Manager({ fund }: { fund: FundPortfolio }) {
  return isInstitutionSlug(fund.institutionSlug) ? (
    <TextLink href={`/ownership/${fund.institutionSlug}`}>{fund.institutionName}</TextLink>
  ) : (
    fund.institutionName
  );
}

/** The fund's file dates, its source and what it is. */
function FundSources({ fund }: { fund: FundPortfolio }) {
  const dates = [...fund.snapshotDates].reverse();
  const source = safeExternalHref(fund.sourceUrl);
  return (
    <div className="sh-people-pair">
      <dl className="sh-people-defs">
        <div>
          <dt>Manager</dt>
          <dd>
            <Manager fund={fund} />
          </dd>
        </div>
        <div>
          <dt>Type</dt>
          <dd>{fundKindLabel(fund)}</dd>
        </div>
        <div>
          <dt>Fund code</dt>
          <dd className="sh-num">{fund.ticker.trim() || "n/a"}</dd>
        </div>
      </dl>
      <div className="sh-people-notes">
        <h2 className="sh-people-small">File dates</h2>
        {dates.length === 0 ? (
          <p className="sh-people-note">No file date is on record.</p>
        ) : (
          <ul className="sh-people-links">
            {dates.map((date) => (
              <li key={date}>
                <Link className="sh-lnk sh-num" href={`?tab=portfolio&as=${date}`} scroll={false} prefetch={false}>
                  {date}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {source ? (
          <p>
            <a className="sh-lnk" href={source} target="_blank" rel="noopener noreferrer">
              View holdings source
            </a>
          </p>
        ) : (
          fund.sourceUrl !== "" && <p>View holdings source</p>
        )}
      </div>
    </div>
  );
}
