import { notFound } from "next/navigation";
import { getInstitutionOrNotFound } from "~/app/actions/getOwnership";
import { NotFoundError } from "~/app/actions/withRetry";
import { generateMetadata as current } from "~/app/ownership/traders/[slug]/page";
import { InvestorPhotoCredit } from "~/@/components/ownership/traders/investor-profile-header";
import { SecPositions } from "~/@/components/ownership/traders/sec-positions";
import { TraderPublicAccounts } from "~/@/components/ownership/traders/trader-public-accounts";
import { JsonLd } from "~/@/components/seo/json-ld";
import { InvestorHead } from "~/@/components/uplift/people/investor-head";
import { HoldingsTable, NoticesTable } from "~/@/components/uplift/people/ownership-tables";
import { Section, TextLink } from "~/@/components/uplift/primitives";
import { graphHref } from "~/@/lib/ownership/graph-links";
import { NOTICE_WINDOW_ALL, defaultNoticeQuery, serialiseNoticeParams } from "~/@/lib/ownership/query";
import { holdingRow, noticeRow } from "~/@/lib/ownership/rows";
import { TRADERS, TRADERS_PATH, directorHref } from "~/@/lib/ownership/traders";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { withShareImage } from "~/@/lib/uplift/share-image";
import { getSecHoldings } from "~/server/traders/get-sec-holdings";
import { investorPageSchema, professionalRecord } from "~/server/traders/profile-metadata";
import { edgarUrl } from "~/server/traders/sec-filings";

/** `/ownership/traders/[slug]` in the uplift: one manager. The current one is app/ownership/traders/[slug]/page.tsx. */

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), { alt: "Investor and reporting manager on Shorted" });
}

export const revalidate = 21600;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it. */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

export default async function TraderPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const person = TRADERS.find((trader) => trader.slug === slug);
  if (!person) notFound();
  const { reporting, director } = person;
  const sec = reporting.market === "US" ? await getSecHoldings(reporting.cik) : null;
  const filings =
    reporting.market === "US"
      ? sec?.periods.flatMap((period) => period.filings.map((filing) => edgarUrl(reporting.cik, filing)))
      : director
        ? [director.source]
        : [];

  return (
    <main id="content" className="sh-page sh-page--flat">
      <JsonLd data={investorPageSchema(person, filings)} />
      <InvestorHead
        person={person}
        crumbs={[
          { label: "Ownership", href: "/ownership" },
          { label: "Traders", href: TRADERS_PATH },
          { label: person.name },
        ]}
        kicker="Trader profile"
        description={`${person.role} · ${person.firm}`}
        record={professionalRecord(person)}
      />
      <div className="sh-people-side">
        <div id="investor-filings" tabIndex={-1} role="region" aria-label="Investor filings">
          {reporting.market === "US"
            ? sec && (
                <div className="sh-kept">
                  <SecPositions cik={reporting.cik} data={sec} />
                </div>
              )
            : reporting.market === "ASX" && <AsxPositions holder={reporting.holder} />}
        </div>
        <aside>
          <div className="sh-kept">
            <TraderPublicAccounts trader={person} />
          </div>
          <section className="sh-card sh-people-pane" aria-label="Reporting manager">
            <h2>Reporting manager</h2>
            <p>
              <strong>{person.firm}</strong>
            </p>
            <p className="sh-people-note">
              {person.firm} reports these holdings. Personal positions require a separately named filing.
            </p>
            <ul className="sh-people-links">
              {reporting.market === "ASX" && (
                <li>
                  <TextLink href={graphHref("person", person.slug)}>Explore ownership graph</TextLink>
                </li>
              )}
              <li>
                <a className="sh-lnk" href={person.roleSource}>
                  Person and firm source
                </a>
              </li>
              <li>
                {reporting.market === "ASX" ? (
                  <TextLink href={`/ownership/${reporting.holder}`}>Firm ownership profile</TextLink>
                ) : (
                  <a className="sh-lnk" href={`https://www.sec.gov/edgar/browse/?CIK=${reporting.cik}`}>
                    All SEC filings
                  </a>
                )}
              </li>
            </ul>
            {director && (
              <>
                <h3>Director disclosures</h3>
                <ul className="sh-people-links">
                  <li>
                    <TextLink href={directorHref(director.code, director.name)}>
                      View {director.name} at ASX:{director.code}
                    </TextLink>
                  </li>
                  <li>
                    <a className="sh-lnk" href={director.source}>
                      Named Appendix 3Y filing
                    </a>
                  </li>
                </ul>
              </>
            )}
          </section>
          <div className="sh-kept">
            <InvestorPhotoCredit slug={person.slug} />
          </div>
        </aside>
      </div>
    </main>
  );
}

async function AsxPositions({ holder }: { holder: string }) {
  let answer;
  try {
    answer = await getInstitutionOrNotFound(holder);
  } catch (error) {
    if (error instanceof NotFoundError) return <p>This firm is currently outside the ownership register.</p>;
    throw error;
  }
  // A read that failed must leave the last good page, and its holdings, in place.
  if (!answer?.institution) throw new Error(`Ownership disclosures are unavailable for ${holder}`);
  const { institution, positions, notices } = answer;
  const latest = notices[0];
  const feed = serialiseNoticeParams({
    ...defaultNoticeQuery(),
    institutionSlug: holder,
    windowDays: NOTICE_WINDOW_ALL,
  });
  return (
    <>
      <Section
        id="voting-interests"
        title="Disclosed voting interests"
        sub={`Reported by ${institution.name}, largest voting interest first.`}
      >
        {latest && (
          <p>
            <a className="sh-lnk" href={safeExternalHref(latest.announcementUrl) ?? "#recent-holder-notices"}>
              Latest notice · {latest.stockCode} · <time dateTime={latest.announcedOn}>{latest.announcedOn}</time>
            </a>
          </p>
        )}
        {positions.length > 0 ? (
          <HoldingsTable
            rows={positions.map(holdingRow)}
            holder={institution.name}
            caption={`Voting interests attributed to ${institution.name}`}
          />
        ) : (
          <p className="sh-people-note">No current substantial interest appears in the notices read for this firm.</p>
        )}
      </Section>
      <Section id="recent-holder-notices" title="Recent holder notices">
        <NoticesTable
          rows={notices.map((notice) => noticeRow(notice, true))}
          caption={`ASX notices associated with ${institution.name}`}
          limit={5}
          onRecord={institution.notices}
        />
        <p>
          <TextLink href={`/ownership/notices?${feed.toString()}`}>Explore the firm’s notice history</TextLink>
        </p>
      </Section>
    </>
  );
}
