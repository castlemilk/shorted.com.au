import { notFound } from "next/navigation";
import { readInvestorPage } from "~/app/ownership/traders/australia/[slug]/investor-data";
import { generateMetadata as current } from "~/app/ownership/traders/australia/[slug]/page";
import { AnnualInterests } from "~/@/components/ownership/traders/annual-interests";
import { AnnualRanks, AnnualRankSummary } from "~/@/components/ownership/traders/annual-ranks";
import { CopyProfileLink } from "~/@/components/ownership/traders/copy-profile-link";
import { FilingHistory } from "~/@/components/ownership/traders/filing-history";
import { FollowInvestor } from "~/@/components/ownership/traders/investor-follow";
import { InvestorPortfolioDeepDive } from "~/@/components/ownership/traders/investor-portfolio-deep-dive";
import { InvestorPhotoCredit } from "~/@/components/ownership/traders/investor-profile-header";
import { SecPositions } from "~/@/components/ownership/traders/sec-positions";
import { TraderPublicAccounts } from "~/@/components/ownership/traders/trader-public-accounts";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import { JsonLd } from "~/@/components/seo/json-ld";
import { InvestorHead } from "~/@/components/uplift/people/investor-head";
import { ButtonLink, Section, TextLink } from "~/@/components/uplift/primitives";
import { AUSTRALIAN_INVESTORS_PATH, investorBySlug, investorHref } from "~/@/lib/ownership/australian-investors";
import { graphHref } from "~/@/lib/ownership/graph-links";
import { registerHref } from "~/@/lib/ownership/kinds";
import { TRADERS_PATH } from "~/@/lib/ownership/traders";
import { withShareImage } from "~/@/lib/uplift/share-image";

/**
 * `/ownership/traders/australia/[slug]` in the uplift: one named investor. The current one is
 * app/ownership/traders/australia/[slug]/page.tsx.
 */

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), {
    alt: "Named Australian investor and source record on Shorted",
  });
}

export const revalidate = 21600;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it. */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

export default async function AustralianInvestorPage({ params }: { params: Promise<{ slug: string }> }) {
  const person = investorBySlug((await params).slug);
  if (!person) notFound();
  const {
    registers,
    parliamentaryMentions,
    secHoldings,
    aecDonations,
    aecFinancialYear,
    aecCensoringNote,
    holdingSnapshots,
    hasSec13f,
    history,
    ranks,
    annualInterests,
    annualOnly,
    related,
    accounts,
    hasSidebar,
    record,
    schema,
  } = await readInvestorPage(person);
  const voting = registers.length > 0 && !annualOnly;
  const held = holdingSnapshots.some((snapshot) => snapshot.current !== null);
  const deepDive = (
    <div className="sh-kept">
      <InvestorPortfolioDeepDive
        investorName={person.name}
        holdings={voting || held ? holdingSnapshots : []}
        parliamentaryMentions={parliamentaryMentions}
        parliamentaryQuery={person.publicRecordQueries?.[0]}
        aecDonations={aecDonations}
        aecFinancialYear={aecFinancialYear}
        aecCensoringNote={aecCensoringNote}
      />
    </div>
  );

  return (
    <main id="content" className="sh-page sh-page--flat">
      <JsonLd data={schema} />
      <InvestorHead
        person={person}
        crumbs={[
          { label: "Ownership", href: "/ownership" },
          { label: "Traders", href: TRADERS_PATH },
          { label: "Australian investors", href: AUSTRALIAN_INVESTORS_PATH },
          { label: person.name },
        ]}
        kicker="Named investor"
        description={person.description}
        record={record}
      >
        <ButtonLink href={graphHref("person", person.slug)}>Ownership graph</ButtonLink>
        <CopyProfileLink path={investorHref(person.slug)} name={person.name} />
        <FollowInvestor showInbox slug={person.slug} name={person.name} />
      </InvestorHead>

      <div className={hasSidebar ? "sh-people-side" : "sh-people-one"}>
        <div id="investor-filings" tabIndex={-1} role="region" aria-label="Investor filings">
          {annualInterests.length > 0 && (
            <div className="sh-kept">
              <AnnualInterests entries={annualInterests} description={record ? person.description : undefined} />
            </div>
          )}
          {voting && (
            <Section
              id="voting-interests"
              title="Disclosed voting interests"
              sub={
                record
                  ? person.description
                  : "Includes the associates named in each notice. Voting power can also change when the issuer’s share count changes."
              }
            >
              {deepDive}
              {(history.length > 0 || ranks.length > 0 || hasSec13f) && (
                <nav aria-label="Related investor records">
                  <ul className="sh-people-links">
                    {hasSec13f && (
                      <li>
                        <a className="sh-lnk" href="#us-sec-13f">
                          US Form 13F holdings
                        </a>
                      </li>
                    )}
                    {history.length > 0 && (
                      <li>
                        <a className="sh-lnk" href="#filing-history">
                          Filing history ({history.length})
                        </a>
                      </li>
                    )}
                    {ranks.length > 0 && (
                      <li>
                        <a className="sh-lnk" href="#annual-register">
                          Annual register
                        </a>
                      </li>
                    )}
                  </ul>
                </nav>
              )}
            </Section>
          )}
          {!voting && (held || parliamentaryMentions.length > 0 || aecDonations.length > 0) && deepDive}
          {hasSec13f && person.sec13f && secHoldings && (
            <Section
              id="us-sec-13f"
              title="US-listed holdings (SEC Form 13F)"
              sub={`Quarterly US equity positions reported directly to the SEC by ${person.sec13f.entityName} (CIK ${person.sec13f.cik}). Values are reported in US dollars as of quarter-end.`}
            >
              <div className="sh-kept">
                <SecPositions cik={person.sec13f.cik} data={secHoldings} />
              </div>
            </Section>
          )}
          {ranks.length > 0 && (
            <Section
              id="annual-register"
              title="Annual shareholder ranks"
              sub={
                annualOnly &&
                record &&
                annualInterests.length === 0 &&
                person.filings.some(({ sourceLabel }) => sourceLabel)
                  ? person.description
                  : undefined
              }
            >
              <div className="sh-kept sh-people-notes">
                <AnnualRankSummary rows={ranks} />
                <AnnualRanks rows={ranks} />
              </div>
              {annualOnly && (
                <ul className="sh-people-notes sh-people-plain">
                  {registers.map(({ filing, asOf, historyLimited }) => (
                    <li key={filing.code} className="sh-people-note">
                      {filing.sourceLabel && (
                        <>
                          <a className="sh-lnk" href={filing.source}>
                            {filing.sourceLabel}
                          </a>
                          {" · "}
                        </>
                      )}
                      <TextLink href={registerHref(filing.code)}>{filing.code} notice register</TextLink>
                      {" · "}
                      {asOf ? (
                        <>
                          No matching notice in {historyLimited ? "the latest 100 releases" : "the records"} through{" "}
                          <time dateTime={asOf}>{asOf}</time>.
                        </>
                      ) : (
                        "Register temporarily unavailable."
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}
          {voting && (
            <Section id="filing-history" title="Filing history">
              {history.length > 0 ? (
                <div className="sh-kept">
                  <FilingHistory rows={history} />
                </div>
              ) : (
                <p className="sh-people-note">No matching notices in the available filing history.</p>
              )}
              {registers.some((register) => !register.asOf) && (
                <p className="sh-people-note">Some company filing history is currently unavailable.</p>
              )}
              {registers.some((register) => register.historyLimited) && (
                <p className="sh-people-note">
                  History covers the latest 100 notices per issuer. Earlier releases may be available on the issuer
                  register.
                </p>
              )}
            </Section>
          )}
          {related.length > 0 && (
            <nav aria-label="Other investors at these issuers">
              <ul className="sh-people-links">
                {related.map(({ code, count }) => (
                  <li key={code}>
                    <TextLink href={`${AUSTRALIAN_INVESTORS_PATH}?issuer=${code}`}>
                      All {count} {code} investor profiles
                    </TextLink>
                  </li>
                ))}
              </ul>
            </nav>
          )}
        </div>
        {hasSidebar && (
          <aside className="sh-kept">
            {accounts && <TraderPublicAccounts trader={person} joint={!!person.jointNames} />}
            <InvestorPhotoCredit slug={person.slug} />
          </aside>
        )}
      </div>

      <div className="sh-kept">
        <DigestSubscribeStrip context="traders" stockCode={registers[0]?.filing.code} />
      </div>
    </main>
  );
}
