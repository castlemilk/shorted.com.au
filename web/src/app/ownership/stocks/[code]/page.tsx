import { filerPath } from "~/@/lib/ownership/named-filer";
import { investorHref, issuerInvestors } from "~/@/lib/ownership/australian-investors";
import { ASX_CODE, directorHref, tradersForHolder, traderHref } from "~/@/lib/ownership/traders";
import { graphHref } from "~/@/lib/ownership/graph-links";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { ExternalLinkSymbol } from "~/@/components/ownership/external-link-glyph";
import { HolderLanes } from "~/@/components/ownership/holder-lanes";
import { NoticeTable } from "~/@/components/ownership/notice-table";
import { OwnershipMethodology } from "~/@/components/ownership/ownership-parts";
import { OwnershipPlate } from "~/@/components/ownership/ownership-plate";
import {
  OwnershipReportError,
  OwnershipSourceLines,
} from "~/@/components/ownership/ownership-provenance";
import { RegisterReadout } from "~/@/components/ownership/register-readout";
import { StockFundTable } from "~/@/components/ownership/stock-fund-table";
import { BreadcrumbStructuredData, Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { NOT_AVAILABLE, formatAmount, formatPct } from "~/@/lib/fundamentals/format";
import { REGISTER_CODE_PATTERN, registerHref } from "~/@/lib/ownership/kinds";
import { registerIsIndexable } from "~/@/lib/ownership/register-indexability";
import { buildHolderLanes } from "~/@/lib/ownership/trace";
import { stockTabHref } from "~/@/lib/stocks/stock-tabs";
import { eyebrow, lede, pageTitle, sectionTitle } from "@/lib/typography";
import { STOCK_CODE_PATTERN } from "~/app/shorts/[stockCode]/stock-page-shared";
import {
  asAtSpan,
  disclosedOf,
  indexFilesOf,
  interestsOf,
  isUnknownRegister,
  readRegister,
  registerCompany,
  registerDescription,
  registerTitle,
} from "./register-data";
import {
  allNoticesHref,
  canonicalOf,
  ceasedSentence,
  plateItems,
  registerJsonLd,
  sourceLines,
  withheldSentence,
} from "./register-copy";

// On-demand ISR, as the institution page: rendered on first visit and cached for
// an hour. The empty generateStaticParams keeps the segment static (the stock
// tabs' rule).
export const revalidate = 21600;
export const dynamicParams = true;
export function generateStaticParams(): Array<{ code: string }> {
  return [];
}

interface PageProps {
  params: Promise<{ code: string }>;
}

const NOINDEX = {
  index: false,
  follow: true,
  googleBot: { index: false, follow: true },
} as const;

/** Notices drawn before "Show all": the newest, as the institution page draws them. */
const NOTICES_SHOWN = 25;

/**
 * The section headings. scroll-mt-20 clears the sticky site header (h-16), so a
 * link such as the Company card's "#funds" lands on its heading, not under it.
 */
const SECTION_HEADING = `${sectionTitle} scroll-mt-20`;

function StockLinks({ code }: { code: string }) {
  const link = "hit-target text-primary underline-offset-4 hover:underline";
  return (
    <ul aria-label="Stock pages" className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
      <li>
        <Link href={stockTabHref(code, "overview")} prefetch={false} className={link}>
          Stock overview →
        </Link>
      </li>
      <li>
        <Link href={`${stockTabHref(code, "company")}#ownership`} prefetch={false} className={link}>
          Company tab →
        </Link>
      </li>
      {ASX_CODE.test(code) && <li>
        <Link href={directorHref(code)} prefetch={false} className={link}>Director disclosures →</Link>
      </li>}
      <li>
        <Link href={stockTabHref(code, "short-interest")} prefetch={false} className={link}>
          Short interest →
        </Link>
      </li>
    </ul>
  );
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const code = (await params).code.toUpperCase();
  if (!REGISTER_CODE_PATTERN.test(code)) return { title: "Stock not found", robots: NOINDEX };
  const data = await readRegister(code);
  if (isUnknownRegister(data)) return { title: "Stock not found", robots: NOINDEX };

  const company = registerCompany(code, data);
  const title = registerTitle(code, company);
  const description = registerDescription(code, company, data);
  const url = canonicalOf(code);
  // Indexable means NO robots key: Next merges metadata key by key, so
  // `robots: undefined` would replace the root layout's googleBot directives.
  const indexable = registerIsIndexable({ holders: data.summary.holders });
  return {
    title,
    description,
    alternates: { canonical: url },
    ...(indexable ? {} : { robots: NOINDEX }),
    // No `images`: the segment's opengraph-image.tsx is the card, and an explicit
    // `images` would shadow it. `twitter` replaces the root's object whole, so
    // it repeats site and creator.
    openGraph: { type: "website", url, title, description, siteName: "Shorted", locale: "en_AU" },
    twitter: { card: "summary_large_image", site: "@shorted___", creator: "@shorted___" },
  };
}

export default async function RegisterPage({ params }: PageProps) {
  const code = (await params).code.toUpperCase();
  if (!REGISTER_CODE_PATTERN.test(code)) notFound();
  const data = await readRegister(code);
  if (isUnknownRegister(data)) notFound();

  const { summary } = data;
  const company = registerCompany(code, data);
  const description = registerDescription(code, company, data);
  const holders = summary.holders;
  const withheld = data.withheldListed;
  const superSpan = asAtSpan(data.fundHoldings, "super_phd");
  const indexFiles = indexFilesOf(data.fundHoldings);
  const drawn = buildHolderLanes({
    holders: data.holders,
    history: data.history,
    asOf: data.asOf,
    historyTotal: data.historyTotal,
  });
  const crumbs = [
    { label: "Ownership", href: "/ownership" },
    { label: "Registers", href: "/ownership/stocks" },
    { label: `${code} register`, href: registerHref(code) },
  ];
  const allNotices = allNoticesHref(code);
  const namedInvestors = issuerInvestors(code);
  const linkedManagers = [...new Set(data.holders.flatMap((holder) => tradersForHolder(holder.institutionSlug)))];
  const jsonLd = registerJsonLd(code, company, description, data.asOf);

  return (
    <>
      <JsonLd data={jsonLd} />
      <DashboardLayout fullWidth>
        <BreadcrumbStructuredData items={crumbs} />
        <div className="mx-auto w-full max-w-[100rem] space-y-10">
          <ExternalLinkSymbol />
          <Breadcrumbs items={crumbs} prefetch={false} />
          <header className="space-y-1.5">
            <div className="flex flex-wrap items-baseline gap-x-3">
              <h1 className={pageTitle}>{company} substantial holders</h1>
              <p className={eyebrow}>ASX:{code} register</p>
            </div>
            <p className={lede}>
              Who holds {code} as its ASX substantial holding notices state it: every holder of 5% or more whose notice
              we could read, what that notice states, and how each holding stepped from notice to notice. Index fund
              files and super fund option disclosures sit beside the notices, never added to them.
            </p>
            <Link href={graphHref("company",code)} prefetch={false} className="inline-flex min-h-10 items-center text-sm font-medium text-primary underline underline-offset-4">Explore {code} ownership graph →</Link>
            {linkedManagers.length > 0 && <ul aria-label="People associated with disclosed holders" className="flex flex-wrap gap-x-5 gap-y-1 text-sm">
              {linkedManagers.map((person) => <li key={person.slug}>
                <Link href={traderHref(person)} prefetch={false} className="text-primary underline-offset-4 hover:underline">
                  {person.name} · {person.firm} →
                </Link>
              </li>)}
            </ul>}
            {(data.holders.length > 0 || data.history.length > 0) && <Link href={filerPath(code)} prefetch={false} className="inline-block text-sm text-primary hover:underline">Follow a filer in {code} →</Link>}
            {namedInvestors.length > 0 && <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
              <span className="text-muted-foreground">Named investor profiles</span>
              {namedInvestors.map((p) => <Link key={p.slug} href={investorHref(p.slug)} prefetch={false} className="text-primary hover:underline">{p.name}</Link>)}
            </div>}
            <OwnershipPlate items={plateItems(data, indexFiles, superSpan)} />
            {summary.hasShortPct && STOCK_CODE_PATTERN.test(code) ? <StockLinks code={code} /> : null}
          </header>

          {/* A plain wrapper: the readout below is the one region this block names "The register". */}
          <div className="space-y-3">
            <h2 id="register" className={SECTION_HEADING}>
              The register
            </h2>
            <RegisterReadout
              code={code}
              disclosed={holders > 0 ? disclosedOf(summary) : NOT_AVAILABLE}
              interests={interestsOf(summary)}
              holders={holders}
              asOf={data.asOf}
              indexPct={summary.hasIndexPct ? formatPct(summary.indexPct, { digits: 2 }) : null}
              indexFiles={indexFiles.files}
              indexFrom={indexFiles.from}
              indexTo={indexFiles.to}
              superOptions={summary.superOptions}
              superValue={summary.hasSuperValue ? formatAmount(summary.superValueAud, "AUD") : null}
              superFrom={superSpan.from}
              superTo={superSpan.to}
              segments={summary.byKind}
              total={summary.disclosedPct}
            />
          </div>

          <section className="space-y-3" aria-labelledby="holders">
            <h2 id="holders" className={SECTION_HEADING}>
              Substantial holders
            </h2>
            {holders === 0 && drawn.lanes.length > 0 ? (
              <p className="text-sm tabular-nums">{ceasedSentence(code, data.historyTotal)}</p>
            ) : null}
            {drawn.lanes.length > 0 ? (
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
            ) : (
              <div className="space-y-2 text-sm text-muted-foreground">
                <p>
                  No substantial holder notices read for this stock. A holder of 5% or more may still exist: a notice
                  never lodged is not on record, and a notice we could not read is withheld.{" "}
                  <Link
                    href="/ownership#method"
                    prefetch={false}
                    className="text-primary underline-offset-4 hover:underline"
                  >
                    How ownership is read →
                  </Link>
                </p>
                {withheld > 0 ? <p className="tabular-nums">{withheldSentence(withheld, code)}</p> : null}
              </div>
            )}
          </section>

          <section className="space-y-3" aria-labelledby="funds">
            <h2 id="funds" className={SECTION_HEADING}>
              Index funds and super options
            </h2>
            <StockFundTable rows={data.fundHoldings} code={code} />
          </section>

          <section className="space-y-3" aria-labelledby="notices">
            <h2 id="notices" className={SECTION_HEADING}>
              Notices
            </h2>
            {data.historyTotal > 0 ? (
              <p className="text-sm">
                <Link
                  href={allNotices}
                  rel="nofollow"
                  prefetch={false}
                  className="hit-target text-primary underline-offset-4 hover:underline"
                >
                  All notices for {code} →
                </Link>
              </p>
            ) : null}
            {data.historyTotal > data.history.length ? (
              <p className="text-sm tabular-nums text-muted-foreground">
                {`The latest ${data.history.length.toLocaleString("en-AU")} of ${data.historyTotal.toLocaleString("en-AU")} notices read for ${code}.`}
              </p>
            ) : null}
            <NoticeTable
              notices={data.history}
              showStock={false}
              showHolder
              caption={`${code}'s substantial holding notices`}
              limit={NOTICES_SHOWN}
              onRecord={data.historyTotal}
            />
          </section>

          <section className="space-y-3" aria-labelledby="method">
            <h2 id="method" className={SECTION_HEADING}>
              Sources and method
            </h2>
            <OwnershipSourceLines lines={sourceLines(code, data, superSpan, indexFiles)} />
            {holders > 0 && withheld > 0 ? (
              <p className="text-xs tabular-nums text-muted-foreground">{withheldSentence(withheld, code)}</p>
            ) : null}
            <OwnershipMethodology className="max-w-[80ch]" />
            <p className="text-xs text-muted-foreground">
              <OwnershipReportError subject={`Ownership data: ${code} register`} />
            </p>
            <p className="text-sm">
              <Link href="/ownership" prefetch={false} className="text-primary underline-offset-4 hover:underline">
                Who owns the ASX →
              </Link>
            </p>
          </section>
        </div>
      </DashboardLayout>
    </>
  );
}
