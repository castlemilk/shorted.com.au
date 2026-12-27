import { notFound, permanentRedirect } from "next/navigation";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getDistinctiveHoldings } from "~/app/actions/getDistinctiveHoldings";
import { getPoliticianExplorerProfile } from "~/app/actions/getPoliticianExplorerProfile";
import { getPoliticianFunding } from "~/app/actions/getPoliticianFunding";
import { getPoliticianOrNotFound } from "~/app/actions/getPoliticians";
import { NotFoundError } from "~/app/actions/withRetry";
import { generateMetadata as current } from "~/app/politicians/[slug]/page";
import { CaveatNote, CoverageNote, SourceLine } from "~/@/components/politicians/compliance";
import { KeyFacts } from "~/@/components/politicians/explorer/key-facts";
import { PoliticianAvatar, PortraitCredit } from "~/@/components/politicians/politician-avatar";
import { registerLastUpdated, selectProfileAggregates } from "~/@/components/politicians/profile/aggregates";
import { buildDeclarationRows } from "~/@/components/politicians/profile/declaration-rows";
import { DeclarationsTable } from "~/@/components/politicians/profile/declarations-table";
import { DistinctiveHoldings } from "~/@/components/politicians/profile/distinctive-holdings";
import { FundingReturns } from "~/@/components/politicians/profile/funding-returns";
import { ParliamentaryAppointments } from "~/@/components/politicians/profile/parliamentary-appointments";
import { RecentChanges, ServiceHistory, SourceDocuments } from "~/@/components/politicians/profile/sections";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { BarList } from "~/@/components/uplift/page/bar-list";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { EntriesOverTime } from "~/@/components/uplift/people/entries-over-time";
import { FinePrint } from "~/@/components/uplift/people/fine-print";
import { PartyTag } from "~/@/components/uplift/people/party-tag";
import { PoliticsNav } from "~/@/components/uplift/people/politics-nav";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { ButtonLink, Section, TextLink } from "~/@/components/uplift/primitives";
import { industryLabel } from "~/@/lib/industry-placeholder";
import {
  fundingReturnRows,
  profileChanges,
  profileFigures,
  profileJsonLd,
  profileKeyFacts,
  profileSegments,
  shortDate,
} from "~/@/lib/politics/profile-page";
import { SENATE_REGISTER_GAP } from "~/@/lib/politics/register-coverage";
import { toDate } from "~/@/lib/politics/timestamp";
import { withShareImage } from "~/@/lib/uplift/share-image";
import { fetchPoliticianAppointments } from "~/server/parliament-v2";

/** `/politicians/[slug]` in the uplift: what one member declares. The current one is app/politicians/[slug]/page.tsx. */

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), { alt: "Parliament's Portfolio — Register of Interests" });
}

export const revalidate = 86400;
/** None at build time: the first visitor of each makes it. */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

export default async function PoliticianPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [data, explorer, distinctive, funding, appointments] = await Promise.all([
    getPoliticianOrNotFound(slug).catch((error: unknown) => {
      if (error instanceof NotFoundError) notFound();
      throw error;
    }),
    getPoliticianExplorerProfile(slug),
    getDistinctiveHoldings(slug),
    getPoliticianFunding(slug),
    fetchPoliticianAppointments(slug).catch(() => []),
  ]);
  // A member who is there must not be "not found" for a day because one read failed.
  if (!data) throw new Error(`The register did not answer for ${slug}`);
  const p = data.politician;
  if (!p) notFound();
  // As the current page: a funding read that did not answer must not be kept for a day as "no returns".
  if (funding === undefined) await bailOnEmptyRender();
  if (data.canonicalSlug && data.canonicalSlug !== slug) permanentRedirect(`/politicians/${data.canonicalSlug}`);

  const role = p.chamber === "senate" ? `Senator for ${p.stateCode}` : `Member for ${p.division}`;
  const url = `https://shorted.com.au/politicians/${p.slug}`;
  const interests = data.interests ?? [];
  const rows = buildDeclarationRows(interests);
  // The rows drawn here, not the counts the index gate reads: a gap and what explains it agree.
  const senateRegisterGap = p.chamber === "senate" && rows.length === 0;
  const asAt = interests
    .map((interest) => toDate(interest.declaredFrom))
    .filter((date): date is Date => !!date)
    .sort((a, b) => b.getTime() - a.getTime())[0];

  const { itemCounts, holderCounts, undatedCount } = selectProfileAggregates(explorer, interests);
  const industryCounts = (explorer?.industryCounts ?? []).map(({ industry, companyCount }) => ({
    industry,
    companyCount,
  }));
  const figures = profileFigures(itemCounts, interests);
  const changes = profileChanges(explorer?.recentChanges ?? []);
  const latestChange = changes.find((change) => !!change.changedOn);
  // Never a refresh clock: the newest dated change, then the newest date on the member's own entries.
  const lastUpdated = registerLastUpdated(latestChange?.changedOn, asAt);
  const keyFacts = profileKeyFacts({ itemCounts, holderCounts, industryCounts, undatedCount, latestChange });
  const { categorySegments, holderSegments } = profileSegments(itemCounts, holderCounts);
  const timeline = (explorer?.timeline ?? []).map(({ month, declaredCount }) => ({ month, count: declaredCount }));
  const industries = industryCounts.filter((row) => row.companyCount > 0 && industryLabel(row.industry));
  const suburbs = data.representedSuburbs ?? [];
  const giftsHref = `/politicians/gifts?member=${encodeURIComponent(p.slug)}`;
  const photo = {
    photoUrl: p.photoUrl,
    photoLicence: p.photoLicence,
    photoAuthor: p.photoAuthor,
    photoSourceUrl: p.photoSourceUrl,
  };
  const sources = new Set(interests.map(({ sourceUrl }) => sourceUrl).filter(Boolean));

  return (
    <main id="content" className="sh-page sh-page--flat">
      <JsonLd data={profileJsonLd(p, role, url)} />
      <LLMMeta
        title={`${p.displayName} — declared interests`}
        description={
          senateRegisterGap
            ? `${p.displayName}, ${role}. ${SENATE_REGISTER_GAP}`
            : `Register of interests entries for ${p.displayName}, ${role}.`
        }
        url={url}
        dataSource={
          senateRegisterGap
            ? "AEC Transparency Register (funding) and the Parliamentary Handbook (identity); the Register of Senators' Interests has not been read into this site"
            : "Registers of Members' and Senators' Interests, Parliament of Australia"
        }
        dataFrequency="continuous during sitting periods"
      />

      <PageHead
        crumbs={[{ label: "Parliament’s Portfolio", href: "/politicians" }, { label: p.displayName }]}
        kicker={p.chamber === "senate" ? "Senator" : "Member of the House of Representatives"}
        title={p.displayName}
        mark={<PoliticianAvatar displayName={p.displayName} partyAb={p.partyAb} size="lg" photo={photo} />}
        lead={
          <span className="sh-people-role">
            <PartyTag party={p.partyAb} />
            <span>{role}</span>
            {p.chamber !== "senate" && p.stateCode && <span>{p.stateCode}</span>}
            {p.firstParliament > 0 && (
              <span>
                parliaments {p.firstParliament}
                {p.lastParliament !== p.firstParliament ? `–${p.lastParliament}` : ""}
              </span>
            )}
          </span>
        }
        actions={
          <>
            <ButtonLink href={`/politicians/compare?a=${encodeURIComponent(p.slug)}`} icon="compare">
              Compare member
            </ButtonLink>
            {figures.giftTravelCount > 0 && (
              <ButtonLink href={giftsHref}>{`Gifts & travel (${figures.giftTravelCount})`}</ButtonLink>
            )}
          </>
        }
      />
      <div className="sh-kept sh-people-notes">
        <ServiceHistory
          terms={(data.terms ?? []).map((term) => ({
            parliament: term.parliament,
            chamber: term.chamber,
            division: term.division,
            stateCode: term.stateCode,
            partyAb: term.partyAb,
          }))}
        />
        <PortraitCredit photo={photo} />
      </div>
      <PoliticsNav />

      {/* Before the lists: an empty list under a heading reads as "declared nothing". */}
      <div className="sh-kept">
        <CoverageNote
          extracted={data.extractedParliaments ?? []}
          partial={data.partialParliaments ?? []}
          pending={data.pendingParliaments ?? []}
          chamber={p.chamber}
          hasRegisterEntries={rows.length > 0}
          terms={(data.terms ?? []).map(({ parliament, chamber }) => ({ parliament, chamber }))}
        />
      </div>

      <div className="sh-people-notes">
        <div className="sh-people-six">
          <FigureStrip
            label="Register counts"
            items={[
              {
                label: "entries currently declared",
                value: figures.currentEntryCount.toLocaleString("en-AU"),
                href: rows.length > 0 ? "#declared-interests" : undefined,
              },
              {
                label: "ASX-listed companies named",
                value: figures.currentCompanyCount.toLocaleString("en-AU"),
              },
              { label: "real-estate declarations", value: figures.realEstateCount.toLocaleString("en-AU") },
              { label: "liabilities entries", value: figures.liabilityCount.toLocaleString("en-AU") },
              {
                label: "gifts and sponsored travel",
                value: figures.giftTravelCount.toLocaleString("en-AU"),
                href: figures.giftTravelCount > 0 ? giftsHref : undefined,
              },
              // No tile without a date: a dash would still say we know when this register last moved.
              ...(lastUpdated ? [{ label: "register last updated", value: shortDate(lastUpdated) }] : []),
            ]}
          />
        </div>
        <FinePrint
          lead={
            <>
              Counts of register <strong>entries</strong> currently declared — never an amount.
            </>
          }
          summary="About these counts"
        >
          <p className="sh-people-note">
            The registers record what is held and not quantity or value, so none of these is an amount. One real-estate
            entry can cover more than one property, so that figure is a floor rather than a count of properties.
          </p>
        </FinePrint>
      </div>

      <div className="sh-people-side">
        <div>
          <Section
            id="declared-interests"
            title="Declared interests"
            sub={
              rows.length > 0
                ? "Every published entry we hold for this member, in the register’s own categories and its own words. The registers record location at suburb or area level only. Each entry links to the original document it was read from."
                : undefined
            }
          >
            {rows.length === 0 ? (
              <p>
                {senateRegisterGap
                  ? SENATE_REGISTER_GAP
                  : "Nothing appears in this member’s register entries for the parliaments listed above."}
              </p>
            ) : (
              <div className="sh-kept">
                <DeclarationsTable rows={rows} memberSlug={p.slug} memberName={p.displayName} />
              </div>
            )}
          </Section>

          {/* Only over rows we hold: a chart of zeroes is an absence claim about a named person. */}
          {rows.length > 0 && (figures.currentEntryCount > 0 || timeline.length > 0) && (
            <Section id="glance" title="What is declared, at a glance">
              <div className="sh-people-pair">
                {categorySegments.length > 0 && (
                  <Counted id="categories" title="Declared categories" items={categorySegments} />
                )}
                {holderSegments.length > 0 && (
                  <Counted id="holders" title="Who each entry is declared for" items={holderSegments} />
                )}
              </div>
              <section className="sh-card sh-people-pane" aria-labelledby="over-time">
                <h3 id="over-time">Entries declared over time</h3>
                <p className="sh-people-note">
                  Monthly count of currently-declared entries whose start date the register records. Entries with no
                  stated date are never given one.
                </p>
                <EntriesOverTime points={timeline} undatedCount={undatedCount} />
              </section>
              {industries.length > 0 && (
                <section className="sh-card sh-people-pane" aria-labelledby="industries">
                  <h3 id="industries">Declared companies by industry</h3>
                  <BarList
                    label="Distinct ASX-listed companies declared by this member, grouped by industry. A count of companies, not an amount."
                    items={industries.map(({ industry, companyCount }) => ({
                      key: industry,
                      name: industry,
                      value: companyCount,
                      text: companyCount,
                    }))}
                    mark={null}
                  />
                </section>
              )}
            </Section>
          )}

          {/* The AEC Transparency Register: its own source, the only one that states amounts, and nothing
              at all when no return names this member. */}
          <div className="sh-kept sh-people-stack">
            <FundingReturns
              {...fundingReturnRows(funding)}
              coverageNote={funding?.coverageNote}
              attributionNote={funding?.attributionNote}
              censoringNote={funding?.censoringNote}
            />
            <ParliamentaryAppointments appointments={appointments} />
          </div>

          {suburbs.length > 0 && (
            <Section
              id="suburbs"
              title="Suburbs represented"
              sub={`Suburbs in ${p.division}. Representing a suburb has nothing to do with owning anything in it.`}
            >
              <details className="sh-people-more">
                <summary>{suburbs.length} suburbs</summary>
                <p className="sh-people-note">{suburbs.join(" · ")}</p>
              </details>
            </Section>
          )}
        </div>

        <aside>
          <div className="sh-kept sh-people-stack">
            {keyFacts.length > 0 && <KeyFacts facts={keyFacts} />}
            <RecentChanges changes={changes} />
            <SourceDocuments
              documents={(explorer?.sourceDocuments ?? []).map(({ label, sourceUrl, parliament, chamber }) => ({
                label,
                sourceUrl,
                parliament,
                chamber,
              }))}
            />
            <DistinctiveHoldings
              holdings={(distinctive?.holdings ?? []).map((holding) => ({
                stockCode: holding.stockCode,
                companyName: holding.companyName,
                industry: holding.industry,
                holder: holding.holder,
                corpusDeclarerCount: holding.corpusDeclarerCount,
                shortPercent: holding.shortPercent,
              }))}
              disclosureNote={distinctive?.disclosureNote}
              moreCount={distinctive?.moreCount ?? 0}
            />
          </div>
          <section className="sh-card sh-people-pane" aria-labelledby="compare">
            <h2 id="compare">Compare</h2>
            <p className="sh-people-note">
              Put this parliamentarian&rsquo;s declared entries side by side with another&rsquo;s. Counts only, both
              sides the same.
            </p>
            <p>
              <TextLink href={`/politicians/compare?a=${p.slug}`}>Compare with…</TextLink>
            </p>
          </section>
        </aside>
      </div>

      <div className="sh-kept sh-people-about">
        {/* A PDF only when every entry shares one: each row above links its own. */}
        <SourceLine
          asAt={asAt}
          pdfUrl={sources.size === 1 ? interests[0]?.sourceUrl : undefined}
          surface={`profile ${p.displayName}`}
        />
        <CaveatNote />
      </div>
    </main>
  );
}

function Counted({ id, title, items }: { id: string; title: string; items: { label: string; count: number }[] }) {
  return (
    <section className="sh-card sh-people-pane" aria-labelledby={id}>
      <h3 id={id}>{title}</h3>
      <BarList
        label={title}
        items={items.map(({ label, count }) => ({ key: label, name: label, value: count, text: count }))}
        mark={null}
      />
      <p className="sh-people-note">
        <span className="sh-num">{items.reduce((sum, { count }) => sum + count, 0)}</span> current entries.
      </p>
    </section>
  );
}
