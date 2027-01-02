import { notFound } from "next/navigation";
import { generateMetadata as current } from "~/app/ownership/stocks/[code]/page";
import {
  allNoticesHref,
  ceasedSentence,
  plateItems,
  registerJsonLd,
  sourceLines,
  withheldSentence,
} from "~/app/ownership/stocks/[code]/register-copy";
import {
  asAtSpan,
  count,
  disclosedOf,
  indexFilesOf,
  interestsOf,
  isUnknownRegister,
  readRegister,
  registerCompany,
  registerDescription,
} from "~/app/ownership/stocks/[code]/register-data";
import { STOCK_CODE_PATTERN } from "~/app/shorts/[stockCode]/stock-page-shared";
import { DisclosedBar } from "~/@/components/ownership/disclosed-bar";
import { ExternalLinkSymbol } from "~/@/components/ownership/external-link-glyph";
import { HolderLanes } from "~/@/components/ownership/holder-lanes";
import { OwnershipMethodology } from "~/@/components/ownership/ownership-parts";
import { OwnershipPlate } from "~/@/components/ownership/ownership-plate";
import { OwnershipReportError, OwnershipSourceLines } from "~/@/components/ownership/ownership-provenance";
import { BAR_CAPTION } from "~/@/components/ownership/register-readout";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { NoticesTable } from "~/@/components/uplift/people/ownership-tables";
import { RegisterFlowLoader } from "~/@/components/uplift/people/register-flow-loader";
import { StockFunds } from "~/@/components/uplift/people/stock-funds";
import { ButtonLink, FigureStrip, Section, TextLink } from "~/@/components/uplift/primitives";
import { StockLogo } from "~/@/components/uplift/stock-logo";
import { NOT_AVAILABLE, formatAmount, formatPct } from "~/@/lib/fundamentals/format";
import { investorHref, issuerInvestors } from "~/@/lib/ownership/australian-investors";
import { graphHref } from "~/@/lib/ownership/graph-links";
import { REGISTER_CODE_PATTERN, asAtRange, registerHref } from "~/@/lib/ownership/kinds";
import { filerPath } from "~/@/lib/ownership/named-filer";
import { noticeRow } from "~/@/lib/ownership/rows";
import { buildHolderLanes } from "~/@/lib/ownership/trace";
import { ASX_CODE, directorHref, traderHref, tradersForHolder } from "~/@/lib/ownership/traders";
import { stockTabHref } from "~/@/lib/stocks/stock-tabs";
import { registerFlow } from "~/@/lib/uplift/register-flow";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/ownership/stocks/[code]` in the uplift: one company's register. The current one is app/ownership/stocks/[code]/page.tsx. */

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), { alt: "Substantial holders from ASX notices, on Shorted" });
}

export const revalidate = 21600;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it. */
export function generateStaticParams(): Array<{ code: string }> {
  return [];
}

/** Notices drawn before the button under them. */
const NOTICES_SHOWN = 25;

export default async function RegisterPage({ params }: { params: Promise<{ code: string }> }) {
  const code = (await params).code.toUpperCase();
  if (!REGISTER_CODE_PATTERN.test(code)) notFound();
  const data = await readRegister(code);
  if (isUnknownRegister(data)) notFound();

  const { summary } = data;
  const { holders } = summary;
  const company = registerCompany(code, data);
  const withheld = data.withheldListed;
  const superSpan = asAtSpan(data.fundHoldings, "super_phd");
  const indexFiles = indexFilesOf(data.fundHoldings);
  const drawn = buildHolderLanes({
    holders: data.holders,
    history: data.history,
    asOf: data.asOf,
    historyTotal: data.historyTotal,
  });
  const flow = registerFlow(code, company, data.holders, data.asOf, summary.disclosedPct);
  const investors = issuerInvestors(code);
  const managers = [...new Set(data.holders.flatMap((holder) => tradersForHolder(holder.institutionSlug)))];
  const superDates = asAtRange(superSpan.from, superSpan.to);

  return (
    <main id="content" className="sh-page sh-page--flat">
      <JsonLd data={registerJsonLd(code, company, registerDescription(code, company, data), data.asOf)} />
      <BreadcrumbStructuredData
        items={[
          { label: "Ownership", href: "/ownership" },
          { label: "Registers", href: "/ownership/stocks" },
          { label: `${code} register`, href: registerHref(code) },
        ]}
      />
      <ExternalLinkSymbol />

      <PageHead
        crumbs={[
          { label: "Ownership", href: "/ownership" },
          { label: "Registers", href: "/ownership/stocks" },
          { label: `${code} register` },
        ]}
        kicker={`ASX:${code} register`}
        title={`${company} substantial holders`}
        mark={<StockLogo code={code} size={44} />}
        lead={
          <>
            Who holds {code} as its ASX substantial holding notices state it: every holder of 5% or more whose notice we
            could read, what that notice states, and how each holding stepped from notice to notice. Index fund files and
            super fund option disclosures sit beside the notices, never added to them.
          </>
        }
        actions={
          <ButtonLink href={graphHref("company", code)} iconRight="arrow-right">
            Explore {code} ownership graph
          </ButtonLink>
        }
      />

      <Section id="register" title="The register">
        <FigureStrip
          label="The register"
          items={[
            {
              label: "Disclosed by notices",
              value: holders > 0 ? disclosedOf(summary) : NOT_AVAILABLE,
              sub:
                holders > 0
                  ? `${count(interestsOf(summary), "interest")} counted once, ${count(holders, "holder")}; not a share of the company`
                  : "no current holder read",
            },
            {
              label: "Index funds tracked",
              value:
                indexFiles.files > 0 && summary.hasIndexPct
                  ? formatPct(summary.indexPct, { digits: 2 })
                  : NOT_AVAILABLE,
              sub:
                indexFiles.files > 0
                  ? `${count(indexFiles.files, "file")}, ${asAtRange(indexFiles.from, indexFiles.to)}`
                  : "no file tracked holds it",
            },
            {
              label: "Super options tracked",
              value: summary.superOptions > 0 ? summary.superOptions.toLocaleString("en-AU") : NOT_AVAILABLE,
              sub:
                summary.superOptions > 0
                  ? summary.hasSuperValue
                    ? `${formatAmount(summary.superValueAud, "AUD")} combined, ${superDates}`
                    : superDates
                  : "none tracked holds it",
            },
          ]}
        />
        {holders > 0 && summary.disclosedPct > 0 && (
          <div className="sh-card sh-kept">
            <DisclosedBar
              segments={summary.byKind}
              total={summary.disclosedPct}
              scaleMax={summary.disclosedPct}
              showFigure={false}
              caption={BAR_CAPTION}
            />
          </div>
        )}
        <div className="sh-kept">
          <OwnershipPlate items={plateItems(data, indexFiles, superSpan)} />
        </div>
      </Section>

      {flow && (
        <RegisterFlowLoader
          data={flow}
          short={summary.hasShortPct && summary.shortAsOf ? { pct: summary.shortPct, asOf: summary.shortAsOf } : undefined}
          notices={{ total: data.historyTotal, href: allNoticesHref(code) }}
        />
      )}

      <Section id="holders" title="Substantial holders">
        {holders === 0 && drawn.lanes.length > 0 && (
          <p className="sh-people-note">{ceasedSentence(code, data.historyTotal)}</p>
        )}
        {drawn.lanes.length > 0 ? (
          <div className="sh-card sh-kept">
            <HolderLanes
              lanes={drawn.lanes}
              from={drawn.from}
              to={drawn.to}
              yearLabels={drawn.yearLabels}
              truncated={drawn.truncated}
              code={code}
              historyTotal={data.historyTotal}
              withheldListed={withheld}
            />
          </div>
        ) : (
          <>
            <p className="sh-people-note">
              No substantial holder notices read for this stock. A holder of 5% or more may still exist: a notice never
              lodged is not on record, and a notice we could not read is withheld.{" "}
              <TextLink href="/ownership#method">How ownership is read</TextLink>
            </p>
            {withheld > 0 && <p className="sh-people-note">{withheldSentence(withheld, code)}</p>}
          </>
        )}
        {(managers.length > 0 || investors.length > 0 || data.holders.length > 0 || data.history.length > 0) && (
          <dl className="sh-people-who">
            {managers.length > 0 && (
              <div>
                <dt>People associated with disclosed holders</dt>
                {managers.map((person) => (
                  <dd key={person.slug}>
                    <TextLink href={traderHref(person)}>
                      {person.name}, {person.firm}
                    </TextLink>
                  </dd>
                ))}
              </div>
            )}
            {investors.length > 0 && (
              <div>
                <dt>Named investor profiles</dt>
                {investors.map((person) => (
                  <dd key={person.slug}>
                    <TextLink href={investorHref(person.slug)}>{person.name}</TextLink>
                  </dd>
                ))}
              </div>
            )}
            {(data.holders.length > 0 || data.history.length > 0) && (
              <div>
                <dt>By the name on the filing</dt>
                <dd>
                  <TextLink href={filerPath(code)}>Follow a filer in {code}</TextLink>
                </dd>
              </div>
            )}
          </dl>
        )}
      </Section>

      <Section id="funds" title="Index funds and super options">
        <StockFunds rows={data.fundHoldings} code={code} />
      </Section>

      <Section
        id="notices"
        title="Notices"
        sub={
          data.historyTotal > data.history.length
            ? `The latest ${data.history.length.toLocaleString("en-AU")} of ${data.historyTotal.toLocaleString("en-AU")} notices read for ${code}.`
            : undefined
        }
      >
        {data.historyTotal > 0 && (
          <p>
            <TextLink href={allNoticesHref(code)} rel="nofollow">
              All notices for {code}
            </TextLink>
          </p>
        )}
        <NoticesTable
          rows={data.history.map((notice) => noticeRow(notice, true))}
          showStock={false}
          caption={`${code}'s substantial holding notices`}
          limit={NOTICES_SHOWN}
          onRecord={data.historyTotal}
        />
      </Section>

      <Section id="method" title="Sources and method">
        <div className="sh-kept sh-people-notes">
          <OwnershipSourceLines lines={sourceLines(code, data, superSpan, indexFiles)} />
          {holders > 0 && withheld > 0 && <p className="sh-people-note">{withheldSentence(withheld, code)}</p>}
          <OwnershipMethodology className="max-w-[80ch]" />
          <p className="sh-people-note">
            <OwnershipReportError subject={`Ownership data: ${code} register`} />
          </p>
        </div>
        <ul className="sh-people-links" aria-label="Stock pages">
          {summary.hasShortPct && STOCK_CODE_PATTERN.test(code) && (
            <>
              <li>
                <TextLink href={stockTabHref(code, "overview")}>Stock overview</TextLink>
              </li>
              <li>
                <TextLink href={`${stockTabHref(code, "company")}#ownership`}>Company tab</TextLink>
              </li>
              {ASX_CODE.test(code) && (
                <li>
                  <TextLink href={directorHref(code)}>Director disclosures</TextLink>
                </li>
              )}
              <li>
                <TextLink href={stockTabHref(code, "short-interest")}>Short interest</TextLink>
              </li>
            </>
          )}
          <li>
            <TextLink href="/ownership">Who owns the ASX</TextLink>
          </li>
        </ul>
      </Section>
    </main>
  );
}
