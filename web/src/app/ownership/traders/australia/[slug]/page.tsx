import { Network } from "lucide-react";
import { graphHref } from "~/@/lib/ownership/graph-links";
import { profilePictures } from "~/server/traders/portraits";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import {
  AnnualRanks,
  AnnualRankSummary,
} from "~/@/components/ownership/traders/annual-ranks";
import { AnnualInterests } from "~/@/components/ownership/traders/annual-interests";
import { JsonLd } from "~/@/components/seo/json-ld";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { FilingHistory } from "~/@/components/ownership/traders/filing-history";
import { FollowInvestor } from "~/@/components/ownership/traders/investor-follow";
import { CopyProfileLink } from "~/@/components/ownership/traders/copy-profile-link";
import { TraderPublicAccounts } from "~/@/components/ownership/traders/trader-public-accounts";
import {
  InvestorPhotoCredit,
  InvestorProfileHeader,
} from "~/@/components/ownership/traders/investor-profile-header";
import {
  InvestorPortfolioDeepDive,
  type AecDonationCrossLink,
  type InvestorHoldingSnapshot,
} from "~/@/components/ownership/traders/investor-portfolio-deep-dive";
import { SecPositions } from "~/@/components/ownership/traders/sec-positions";
import {
  AUSTRALIAN_INVESTORS_PATH,
  annualInterestsForInvestor,
  investorBySlug,
  investorCodes,
  issuerInvestors,
  investorHref,
  ranksForInvestor,
} from "~/@/lib/ownership/australian-investors";
import { readFilingIdentity } from "~/@/lib/ownership/investor-disclosures";
import { registerHref } from "~/@/lib/ownership/kinds";
import { TRADERS_PATH } from "~/@/lib/ownership/traders";
import type { PoliticianGiftEntryRow } from "@/lib/politics/gifts-types";
import { sectionTitle } from "~/@/lib/typography";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getStockOwnership } from "~/app/actions/getOwnership";
import { getStock } from "~/app/actions/getStock";
import { listTopDonors } from "~/app/actions/getDonations";
import { fetchPoliticianGifts } from "~/server/parliament-v2";
import { getSecHoldings } from "~/server/traders/get-sec-holdings";
import { edgarUrl } from "~/server/traders/sec-filings";
import { publicAccounts } from "~/server/traders/public-accounts";
import {
  investorPageMetadata,
  investorPageSchema,
  professionalRecord,
} from "~/server/traders/profile-metadata";

export const revalidate = 21600;
export const dynamicParams = true;
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const person = investorBySlug((await params).slug);
  if (!person) notFound();
  return investorPageMetadata(person);
}

const link = "text-primary underline underline-offset-4 hover:decoration-2";

export default async function AustralianInvestorPage({ params }: Props) {
  const person = investorBySlug((await params).slug);
  if (!person) notFound();
  const [
    registers,
    stockMetrics,
    parliamentaryMentions,
    secHoldings,
    topDonorsResp,
  ] = await Promise.all([
      Promise.all(
        person.filings.map(async (f) =>
          readFilingIdentity(
            f,
            await getStockOwnership(f.code).catch(() => undefined),
          ),
        ),
      ),
      Promise.all(
        person.filings.map(async (f) => ({
          code: f.code,
          stock: await getStock(f.code).catch(() => undefined),
        })),
      ),
      (async (): Promise<PoliticianGiftEntryRow[]> => {
        const queries = person.publicRecordQueries ?? [];
        if (queries.length === 0) return [];
        const pages = await Promise.all(
          queries.map((query) =>
            fetchPoliticianGifts({ query, currentOnly: false, limit: 15 }).catch(
              () => undefined,
            ),
          ),
        );
        const seen = new Set<string>();
        const deduped: PoliticianGiftEntryRow[] = [];
        for (const page of pages) {
          for (const entry of page?.entries ?? []) {
            const key = `${entry.slug}|${entry.itemNo}|${entry.declaredFrom}|${entry.declaredText.toLowerCase()}`;
            if (seen.has(key)) continue;
            seen.add(key);
            deduped.push(entry);
          }
        }
        return deduped.slice(0, 12);
      })(),
      person.sec13f
        ? getSecHoldings(person.sec13f.cik).catch(() => null)
        : Promise.resolve(null),
      person.aecDonorQueries?.length
        ? listTopDonors({ limit: 200 }).catch(() => undefined)
        : Promise.resolve(undefined),
    ]);
  const aecDonations: AecDonationCrossLink[] = (() => {
    const terms = (person.aecDonorQueries ?? []).map((q) => q.toLowerCase());
    if (terms.length === 0 || !topDonorsResp?.donors?.length) return [];
    const matched: AecDonationCrossLink[] = [];
    for (const donor of topDonorsResp.donors) {
      const hay = `${donor.donorName} ${donor.donorNameNorm}`.toLowerCase();
      if (!terms.some((t) => hay.includes(t))) continue;
      const totalCents = Number(donor.totalCents ?? 0);
      if (!Number.isFinite(totalCents) || totalCents <= 0) continue;
      matched.push({
        donorName: donor.donorName,
        totalCents,
        receiptCount: Number(donor.receiptCount ?? 0),
        recipients: (donor.recipients ?? [])
          .map((r) => ({
            partyGroup: r.partyGroup,
            amountCents: Number(r.amountCents ?? 0),
          }))
          .filter((r) => r.partyGroup && r.amountCents > 0),
      });
    }
    return matched.slice(0, 8);
  })();
  const aecFinancialYear = topDonorsResp?.financialYear ?? undefined;
  const aecCensoringNote = topDonorsResp?.censoringNote ?? undefined;
  if (registers.some((r) => !r.asOf)) await bailOnEmptyRender();
  registers.sort((a, b) =>
    (b.current?.date ?? "").localeCompare(a.current?.date ?? ""),
  );
  const stockByCode = new Map(stockMetrics.map((m) => [m.code, m.stock]));
  const holdingSnapshots: InvestorHoldingSnapshot[] = registers.map(
    ({ filing, company, asOf, current }) => {
      const stock = stockByCode.get(filing.code);
      const rawMarketCap = Number(stock?.marketCap ?? 0);
      const marketCapAud =
        Number.isFinite(rawMarketCap) && rawMarketCap > 0 ? rawMarketCap : null;
      const totalIssued = Number(stock?.totalProductInIssue ?? 0);
      const annual = filing.annualInterest;
      const annualPct =
        annual?.amount.pct ??
        (annual?.amount.shares && totalIssued > 0
          ? (annual.amount.shares / totalIssued) * 100
          : undefined);
      const effectiveCurrent =
        current ??
        (annual && annualPct !== undefined && annualPct > 0
          ? {
              name: filing.filedName,
              form: "Annual",
              pct: Number(annualPct.toFixed(2)),
              date: annual.date,
              votes: annual.amount.shares
                ? annual.amount.shares.toLocaleString("en-AU")
                : undefined,
              source: filing.source,
            }
          : null);
      const estimatedStakeAud =
        marketCapAud !== null && effectiveCurrent && effectiveCurrent.pct > 0
          ? marketCapAud * (effectiveCurrent.pct / 100)
          : null;
      const rawShort =
        stock && typeof stock.percentageShorted === "number"
          ? stock.percentageShorted
          : null;
      const shortPercent =
        rawShort !== null && Number.isFinite(rawShort) && rawShort >= 0
          ? rawShort
          : null;
      const rawDtc =
        stock && typeof stock.daysToCover === "number"
          ? stock.daysToCover
          : null;
      const daysToCover =
        rawDtc !== null && Number.isFinite(rawDtc) && rawDtc > 0 ? rawDtc : null;
      return {
        code: filing.code,
        company: company.length > 0 ? company : (annual?.company ?? ""),
        filedName: filing.filedName,
        filingSource: filing.source,
        filingSourceLabel: filing.sourceLabel,
        filingBasis: filing.basis,
        asOf,
        current: effectiveCurrent,
        industry: stock?.industry ?? "",
        tags: stock?.tags ?? [],
        marketCapAud,
        estimatedStakeAud,
        shortPercent,
        daysToCover,
      };
    },
  );
  const hasSec13f = Boolean(
    person.sec13f && secHoldings && secHoldings.periods.length > 0,
  );
  const history = registers
    .flatMap((r) => r.history)
    .sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        (b.source ?? "").localeCompare(a.source ?? ""),
    );
  const ranks = ranksForInvestor(person.slug);
  const annualInterests = annualInterestsForInvestor(person);
  const annualOnly =
    (ranks.length > 0 || annualInterests.length > 0) &&
    registers.every(
      (r) => r.filing.basis === "annual" && !r.current && !r.history.length,
    );
  const related = investorCodes(person)
    .map((code) => ({ code, count: issuerInvestors(code).length }))
    .filter((r) => r.count > 1);
  const accounts = publicAccounts[person.slug];
  const hasSidebar = Boolean(
    accounts ?? profilePictures(person.slug).some((p) => p.local),
  );
  const record = professionalRecord(person);
  return (
    <DashboardLayout>
      <JsonLd
        data={investorPageSchema(
          person,
          [
            ...registers.flatMap((r) =>
              r.current?.source ? [r.current.source] : [],
            ),
            ...(person.sec13f && secHoldings
              ? secHoldings.periods.flatMap((p) =>
                  p.filings.map((f) => edgarUrl(person.sec13f!.cik, f)),
                )
              : []),
          ],
        )}
      />
      <div className="mx-auto min-w-0 max-w-6xl space-y-5 max-[359px]:-mx-5 sm:space-y-6">
        <InvestorProfileHeader
          person={person}
          description={person.description}
          record={record}
          crumbs={[
            { label: "Ownership", href: "/ownership" },
            { label: "Traders", href: TRADERS_PATH },
            { label: "Australian investors", href: AUSTRALIAN_INVESTORS_PATH },
            { label: person.name, href: investorHref(person.slug) },
          ]}
        >
          <Link
            prefetch={false}
            href={graphHref("person", person.slug)}
            className="inline-flex min-h-10 items-center gap-1 text-sm text-primary hover:underline"
          >
            <Network className="size-3.5" aria-hidden="true" />
            Ownership graph
          </Link>
          <CopyProfileLink path={investorHref(person.slug)} name={person.name} />
          <FollowInvestor showInbox slug={person.slug} name={person.name} />
        </InvestorProfileHeader>
        <div
          className={
            hasSidebar
              ? "grid min-w-0 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_17rem] lg:gap-8"
              : "min-w-0"
          }
        >
          <div
            id="investor-filings"
            tabIndex={-1}
            role="region"
            aria-label="Investor filings"
            className="min-w-0 scroll-mt-32 space-y-6"
          >
            {annualInterests.length > 0 && (
              <AnnualInterests
                entries={annualInterests}
                description={record ? person.description : undefined}
              />
            )}
            {registers.length > 0 && !annualOnly && (
              <section
                id="voting-interests"
                tabIndex={-1}
                aria-label="Disclosed voting interests"
                className="scroll-mt-32 space-y-4"
              >
                <div className="space-y-1.5">
                  <h2 className={sectionTitle}>Disclosed voting interests</h2>
                  <p className="max-w-3xl text-sm text-muted-foreground">
                    {record
                      ? person.description
                      : "Includes the associates named in each notice. Voting power can also change when the issuer’s share count changes."}
                  </p>
                </div>
                <InvestorPortfolioDeepDive
                  investorName={person.name}
                  holdings={holdingSnapshots}
                  parliamentaryMentions={parliamentaryMentions}
                  parliamentaryQuery={person.publicRecordQueries?.[0]}
                  aecDonations={aecDonations}
                  aecFinancialYear={aecFinancialYear}
                  aecCensoringNote={aecCensoringNote}
                />
                {(history.length > 0 || ranks.length > 0 || hasSec13f) && (
                  <nav
                    aria-label="Related investor records"
                    className="flex flex-wrap gap-x-5 text-xs"
                  >
                    {hasSec13f && (
                      <a
                        href="#us-sec-13f"
                        className={`inline-flex min-h-10 items-center ${link}`}
                      >
                        US Form 13F holdings ↓
                      </a>
                    )}
                    {history.length > 0 && (
                      <a
                        href="#filing-history"
                        className={`inline-flex min-h-10 items-center ${link}`}
                      >
                        Filing history ({history.length}) ↓
                      </a>
                    )}
                    {ranks.length > 0 && (
                      <a
                        href="#annual-register"
                        className={`inline-flex min-h-10 items-center ${link}`}
                      >
                        Annual register ↓
                      </a>
                    )}
                  </nav>
                )}
              </section>
            )}
            {(registers.length === 0 || annualOnly) &&
              (holdingSnapshots.some((h) => h.current !== null) ||
                parliamentaryMentions.length > 0 ||
                aecDonations.length > 0) && (
                <InvestorPortfolioDeepDive
                  investorName={person.name}
                  holdings={
                    holdingSnapshots.some((h) => h.current !== null)
                      ? holdingSnapshots
                      : []
                  }
                  parliamentaryMentions={parliamentaryMentions}
                  parliamentaryQuery={person.publicRecordQueries?.[0]}
                  aecDonations={aecDonations}
                  aecFinancialYear={aecFinancialYear}
                  aecCensoringNote={aecCensoringNote}
                />
              )}
            {hasSec13f && person.sec13f && secHoldings && (
              <section
                id="us-sec-13f"
                tabIndex={-1}
                aria-label="US Form 13F equity holdings"
                className="scroll-mt-32 space-y-3 border-t pt-6"
              >
                <div className="space-y-1">
                  <h2 className={sectionTitle}>
                    US-listed holdings (SEC Form 13F)
                  </h2>
                  <p className="max-w-3xl text-sm text-muted-foreground">
                    Quarterly US equity positions reported directly to the SEC
                    by {person.sec13f.entityName} (CIK {person.sec13f.cik}).
                    Values are reported in US dollars as of quarter-end.
                  </p>
                </div>
                <SecPositions cik={person.sec13f.cik} data={secHoldings} />
              </section>
            )}
            {ranks.length > 0 && (
              <section
                id="annual-register"
                tabIndex={-1}
                aria-label="Annual shareholder ranks"
                className="min-w-0 scroll-mt-32 space-y-3"
              >
                <h2 className={sectionTitle}>Annual shareholder ranks</h2>
                {annualOnly &&
                  record &&
                  !annualInterests.length &&
                  person.filings.some((f) => f.sourceLabel) && (
                    <p className="max-w-3xl text-sm text-muted-foreground">
                      {person.description}
                    </p>
                  )}
                <AnnualRankSummary rows={ranks} />
                <AnnualRanks rows={ranks} />
                {annualOnly && (
                  <ul className="space-y-1 text-xs leading-relaxed text-muted-foreground">
                    {registers.map(({ filing, asOf, historyLimited }) => (
                      <li key={filing.code}>
                        {filing.sourceLabel && (
                          <>
                            <a href={filing.source} className={link}>
                              {filing.sourceLabel}
                            </a>
                            {" · "}
                          </>
                        )}
                        <Link
                          href={registerHref(filing.code)}
                          className={link}
                          prefetch={false}
                        >
                          {filing.code} notice register
                        </Link>
                        {" · "}
                        {asOf ? (
                          <>
                            No matching notice in{" "}
                            {historyLimited
                              ? "the latest 100 releases"
                              : "the records"}{" "}
                            through{" "}
                            <time dateTime={asOf} className="whitespace-nowrap">
                              {asOf}
                            </time>
                            .
                          </>
                        ) : (
                          "Register temporarily unavailable."
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
            {registers.length > 0 && !annualOnly && (
              <section
                id="filing-history"
                tabIndex={-1}
                aria-label="Filing history"
                className="scroll-mt-32 space-y-3"
              >
                <h2 className={sectionTitle}>Filing history</h2>
                {history.length > 0 ? (
                  <FilingHistory rows={history} />
                ) : (
                  <p className="text-sm">
                    No matching notices in the available filing history.
                  </p>
                )}
                {registers.some((r) => !r.asOf) && (
                  <p className="text-sm text-muted-foreground">
                    Some company filing history is currently unavailable.
                  </p>
                )}
                {registers.some((r) => r.historyLimited) && (
                  <p className="text-sm text-muted-foreground">
                    History covers the latest 100 notices per issuer. Earlier
                    releases may be available on the issuer register.
                  </p>
                )}
              </section>
            )}
            {related.length > 0 && (
              <nav
                aria-label="Other investors at these issuers"
                className="flex flex-wrap gap-x-5 text-sm"
              >
                {related.map(({ code, count }) => (
                  <Link
                    key={code}
                    href={`${AUSTRALIAN_INVESTORS_PATH}?issuer=${code}`}
                    prefetch={false}
                    className={`inline-flex min-h-11 items-center ${link}`}
                  >
                    All {count} {code} investor profiles
                  </Link>
                ))}
              </nav>
            )}
          </div>
          {hasSidebar && (
            <aside className="min-w-0 space-y-5 lg:border-l lg:pl-5">
              {accounts && (
                <TraderPublicAccounts
                  trader={person}
                  joint={!!person.jointNames}
                />
              )}
              <InvestorPhotoCredit slug={person.slug} />
            </aside>
          )}
        </div>
        <DigestSubscribeStrip
          context="traders"
          stockCode={registers[0]?.filing.code}
        />
      </div>
    </DashboardLayout>
  );
}
