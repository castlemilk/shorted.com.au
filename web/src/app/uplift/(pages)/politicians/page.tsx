import { loadPoliticianTable } from "~/app/actions/politicianTable";
import { metadata as current } from "~/app/politicians/page";
import { AboutThisData } from "~/@/components/politicians/explorer/about-this-data";
import { CaveatNote, CoverageNote, DeclaredEntity, SourceLine } from "~/@/components/politicians/compliance";
import { PartyTileStyles, partyMonogram, partyTileClass } from "~/@/components/politicians/party-mark";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { BarList } from "~/@/components/uplift/page/bar-list";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { PageTiles, type PageTile } from "~/@/components/uplift/people/bits";
import { ChangeFeed } from "~/@/components/uplift/people/change-feed";
import { FinePrint } from "~/@/components/uplift/people/fine-print";
import { MemberTable } from "~/@/components/uplift/people/member-table";
import { PartyIndustry } from "~/@/components/uplift/people/party-industry";
import { PoliticsNav } from "~/@/components/uplift/people/politics-nav";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { Section } from "~/@/components/uplift/primitives";
import {
  DESCRIPTION,
  HUB_URL,
  REGISTER_SOURCE_URL,
  REPORT_ERROR_HREF,
  TITLE,
  plural,
  politiciansHub,
  shortDate,
  signed,
} from "~/@/lib/politics/hub-data";
import { partyLabel } from "~/@/lib/politics/party-palette";
import { SENATE_REGISTER_GAP_CORPUS } from "~/@/lib/politics/register-coverage";
import { registerHeatmapProps } from "~/@/lib/politics/register-heatmap-data";
import { toDate } from "~/@/lib/politics/timestamp";
import { withShareImage } from "~/@/lib/uplift/share-image";
import { RegisterChangeKind } from "~/gen/shorts/v1alpha1/politicians_pb";

/** `/politicians` in the uplift: Parliament's Portfolio. The current one is app/politicians/page.tsx. */

export const metadata = withShareImage(current, { alt: "Australian Politicians' Share Register" });

// As app/politicians/page.tsx.
export const revalidate = 21600;

const ELSEWHERE: readonly PageTile[] = [
  {
    href: "/politicians/gifts",
    title: "Gifts and sponsored travel",
    body: "Search verbatim Item 11 (Gifts) and Item 12 (Sponsored travel or hospitality) declarations across parliament, with topic filters, holder breakdown, and direct APH PDF links.",
    icon: "docs",
  },
  {
    href: "/politicians/donations",
    title: "Party funding and donations",
    body: "A separate source: what registered parties declared receiving each financial year, who the payers were, and which of them are ASX-listed companies, as lodged with the AEC. Party money is not attributable to any individual member.",
    icon: "institution",
  },
  {
    href: "/politicians/compare",
    title: "Compare two members",
    body: "Put two members side by side: what each declares, what both declare, and where they differ. Counts only, symmetrically — no score and no ranking between them.",
    icon: "compare",
  },
  {
    href: "/politicians/short-interest",
    title: "Short interest",
    body: "Declared interests in companies carrying short interest.",
    icon: "short-interest",
  },
  {
    href: "/politicians/changes",
    title: "Recent changes",
    body: "Recent register additions and removals.",
    icon: "refresh",
  },
];

export default async function PoliticiansPage() {
  const hub = await politiciansHub();
  const { overview, explorer, extracted, partial, pending } = hub;
  const events = hub.changes?.events ?? [];
  const stocks = hub.mostHeld?.stocks ?? [];
  const states = hub.analytics?.states ?? [];

  return (
    <main id="content" className="sh-page sh-page--flat">
      <JsonLd data={hub.jsonLd} />
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={HUB_URL}
        dataSource="Registers of Members' and Senators' Interests, Parliament of Australia"
        dataFrequency="continuous during sitting periods"
        keywords={["register of interests", "MP shareholdings", "declared interests"]}
      />

      <PageHead
        kicker="Parliament’s Portfolio · Influence layer"
        title="What federal MPs and senators declare"
        lead={
          <>
            What federal parliamentarians declare in the Registers of Members&rsquo; and Senators&rsquo; Interests: the
            companies, the suburbs, the gifts and sponsored travel, and how the declarations change. The registers
            record <strong>what</strong> is held; they do not record quantity or value.
          </>
        }
      />
      <PoliticsNav active="overview" />

      <Section id="members" title="Every parliamentarian, and what they declare">
        <MemberTable
          initialPage={hub.table}
          loadPage={loadPoliticianTable}
          stateOptions={hub.stateOptions}
          partyOptions={hub.partyOptions}
        />
        <div className="sh-kept">
          <SourceLine asAt={hub.asAt} surface="politicians hub" />
        </div>
      </Section>

      <Section id="counts" title="The registers in numbers">
        <div className="sh-people-six">
          <FigureStrip
            label="Register counts"
            items={hub.tiles.map(({ count, label, meta, href }) => ({
              label,
              value: count.toLocaleString("en-AU"),
              sub: meta,
              href,
            }))}
          />
        </div>
        <FinePrint
          lead="Counts of register entries and of the things they name — never an amount."
          summary="About these counts"
        >
          <p className="sh-people-note">
            A real-estate entry can list more than one address, so that figure is a floor on what was declared, not a
            tally of properties.
          </p>
          {hub.senatorCount > 0 && (
            <p className="sh-people-note">
              The first tile counts everyone we hold an identity for, in both chambers;{" "}
              <strong className="sh-num">{hub.senatorCount}</strong> of them are senators. The remaining tiles count
              the register. {SENATE_REGISTER_GAP_CORPUS}
            </p>
          )}
        </FinePrint>

        <div className="sh-people-pair">
          {hub.donutSegments.length > 0 && (
            <section className="sh-card sh-people-pane" aria-labelledby="by-category">
              <h3 id="by-category">What is declared, by category</h3>
              <BarList
                label="Entries currently declared in each category of the register"
                items={hub.donutSegments.map(({ label, count }) => ({
                  key: label,
                  name: label,
                  value: count,
                  text: count.toLocaleString("en-AU"),
                }))}
                mark={null}
              />
              <p className="sh-people-note">
                <span className="sh-num">
                  {hub.donutSegments.reduce((sum, { count }) => sum + count, 0).toLocaleString("en-AU")}
                </span>{" "}
                entries in all.
              </p>
            </section>
          )}
          {(hub.industryTrends.length > 0 || hub.hasExplorer) && (
            <section className="sh-card sh-people-pane" aria-labelledby="by-industry">
              <h3 id="by-industry">Industry movement</h3>
              {hub.industryTrends.length > 0 ? (
                <>
                  <div className="sh-table-wrap sh-people-inset">
                    <table className="sh-table sh-table--compact">
                      <thead>
                        <tr>
                          <th scope="col">Industry</th>
                          <th scope="col" className="is-num">
                            90 days ago
                          </th>
                          <th scope="col" className="is-num">
                            Now
                          </th>
                          <th scope="col" className="is-num">
                            Change
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {hub.industryTrends.slice(0, 8).map(({ industry, count90dAgo, currentCount }) => (
                          <tr key={industry}>
                            <th scope="row">{industry}</th>
                            <td className="is-num">{count90dAgo}</td>
                            <td className="is-num">{currentCount}</td>
                            <td className="is-num">{signed(currentCount - count90dAgo)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="sh-people-note">
                    Distinct ASX-listed companies declared in each industry, now and 90 days ago. Dated entries only: an
                    entry whose start date the register does not state is excluded from both sides.
                  </p>
                </>
              ) : (
                <p className="sh-people-note">No dated movement to compare over the last 90 days.</p>
              )}
            </section>
          )}
        </div>
      </Section>

      {(hub.hasExplorer || events.length > 0) && (
        <Section
          id="activity"
          title="Recent filings"
          action={{ href: "/politicians/changes", label: "Every addition and removal" }}
        >
          <div className="sh-people-pair">
            {events.length > 0 && (
              <div className="sh-card">
                <ChangeFeed
                  label="Recent filings"
                  entries={events.slice(0, 4).map((event, index) => ({
                    key: `${event.politician?.slug ?? "member"}-${index}`,
                    date: shortDate(toDate(event.changedOn)),
                    added: event.kind === RegisterChangeKind.ADDED,
                    member: event.politician && {
                      slug: event.politician.slug,
                      name: event.politician.displayName,
                    },
                    body: (
                      <DeclaredEntity
                        declaredText={event.declaredText}
                        stockCode={event.stockCode}
                        companyName={event.companyName}
                        entityKind={event.entityKind}
                      />
                    ),
                  }))}
                />
              </div>
            )}
            {hub.hasExplorer && (
              <div className="sh-card sh-people-pane">
                <h3>Recent activity</h3>
                <p>
                  <strong className="sh-num">{explorer?.changes7d ?? 0}</strong>{" "}
                  {plural(explorer?.changes7d ?? 0, "entry", "entries")} entered or left the registers in the last 7
                  days, across <strong className="sh-num">{explorer?.membersChanged7d ?? 0}</strong>{" "}
                  {plural(explorer?.membersChanged7d ?? 0, "member", "members")}.
                </p>
                <p className="sh-people-note">
                  Over 30 days: {explorer?.changes30d ?? 0} {plural(explorer?.changes30d ?? 0, "entry", "entries")}{" "}
                  across {explorer?.membersChanged30d ?? 0}{" "}
                  {plural(explorer?.membersChanged30d ?? 0, "member", "members")}. A change is an entry appearing in or
                  leaving the register — not a transaction.
                </p>
                <h3>Coverage</h3>
                {extracted.length + partial.length + pending.length > 0 ? (
                  <div className="sh-kept">
                    <CoverageNote extracted={extracted} partial={partial} pending={pending} />
                  </div>
                ) : (
                  <p className="sh-people-note">
                    Register documents published by the Parliament of Australia for parliaments{" "}
                    {overview?.firstParliament ?? explorer?.firstParliament}–
                    {overview?.lastParliament ?? explorer?.lastParliament}.
                  </p>
                )}
              </div>
            )}
          </div>
        </Section>
      )}

      <Section
        id="most-declared"
        title="Most-declared ASX-listed companies"
        sub={
          <>
            Counted by <strong>number of members declaring an interest</strong> — not by any amount. The bars compare
            people, nothing more.
          </>
        }
      >
        {/* Bare rows and plain links, as the current page: 200 of them, sent once as HTML and once more as data. */}
        <div className="sh-table-wrap sh-people-window sh-people-bars">
          <table className="sh-table sh-table--compact">
            <caption className="sh-visually-hidden">
              Number of federal parliamentarians declaring an interest in each ASX-listed company. A count of
              declarations, not an amount invested.
            </caption>
            <thead>
              <tr>
                <th scope="col">Company</th>
                <th scope="col">Members declaring</th>
              </tr>
            </thead>
            <tbody>
              {stocks.map(({ stockCode, companyName, politicianCount }) => (
                <tr key={stockCode}>
                  <th scope="row">
                    <a href={`/shorts/${stockCode}`}>{stockCode}</a>
                    <span>{companyName}</span>
                  </th>
                  <td>
                    <div>
                      <i style={{ width: `${Math.round((politicianCount / hub.maxCount) * 1000) / 10}%` }} />
                      {politicianCount}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="sh-people-note sh-num">
          {hub.mostHeldCount < hub.declaredCompanyTotal
            ? `Showing the ${hub.mostHeldCount} most-declared of ${hub.declaredCompanyTotal} companies declared in the registers.`
            : `Showing all ${hub.mostHeldCount} companies declared in the registers.`}
        </p>
      </Section>

      {states.length > 0 && (
        <Section
          id="by-state"
          title="Members declaring company interests, by state"
          sub="Where the members whose registers we have read sit, among those declaring a company interest — a count of people, and a function of how many seats a state has as much as anything else. Senators are not in this count."
        >
          <div className="sh-table-wrap sh-people-bars">
            <table className="sh-table sh-table--compact">
              <caption className="sh-visually-hidden">
                Number of federal parliamentarians from each state or territory declaring an interest in an ASX-listed
                company.
              </caption>
              <thead>
                <tr>
                  <th scope="col">State</th>
                  <th scope="col">Members declaring</th>
                  <th scope="col" className="is-num">
                    Distinct companies
                  </th>
                </tr>
              </thead>
              <tbody>
                {states.map(({ stateCode, people, companies }) => (
                  <tr key={stateCode}>
                    <th scope="row">{stateCode}</th>
                    <td>
                      <div>
                        <i style={{ width: `${(people / hub.maxStatePeople) * 100}%` }} />
                        {people}
                      </div>
                    </td>
                    <td className="is-num">{companies}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      <Section
        id="party-industry"
        title="Which parties declare interests in which industries"
        sub={
          <>
            Each cell counts <strong>members</strong>, not holdings and not money — a member who declares four banks is
            one member.
          </>
        }
      >
        <FinePrint summary="How these cells are counted">
          <p className="sh-people-note">
            The registers record no quantity or value, so nothing here can be weighted by size. Every cell is counted
            over the registers we have read — both chambers, though older, scanned Senate volumes are not read yet — so
            a small row can be our coverage rather than that party&rsquo;s declarations.
          </p>
        </FinePrint>
        <PartyIndustry {...registerHeatmapProps(hub.analytics)} />
      </Section>

      <Section id="roll" title="Every parliamentarian">
        {hub.senatorCount > 0 && <p className="sh-people-note">{SENATE_REGISTER_GAP_CORPUS}</p>}
        <details className="sh-people-more">
          <summary>{hub.people?.total ?? 0} members and senators</summary>
          <div>
            <PartyTileStyles />
            {/* Plain links, as the current page: a directory of hundreds, not likely next steps. */}
            <ul className="sh-people-dir">
              {hub.roll.map((person) => {
                const where = [person.partyAb ? partyLabel(person.partyAb) : "", person.division, person.stateCode]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <li key={person.slug}>
                    <a href={`/politicians/${person.slug}`}>{person.displayName}</a>
                    {where && (
                      <p>
                        {person.partyAb && (
                          <span className={partyTileClass(person.partyAb)} aria-hidden>
                            {partyMonogram(person.partyAb)}
                          </span>
                        )}
                        {where}
                      </p>
                    )}
                    <p>{`${person.declaredListedCount} listed · ${person.declaredPropertyCount} property`}</p>
                  </li>
                );
              })}
            </ul>
          </div>
        </details>
      </Section>

      <Section id="elsewhere" title="Where else this appears">
        <PageTiles label="More of Parliament's Portfolio" tiles={ELSEWHERE} />
      </Section>

      <div className="sh-kept sh-people-about">
        <AboutThisData
          sourceHref={REGISTER_SOURCE_URL}
          licence={hub.licence}
          asAt={hub.asAtIso}
          updateCadence="Re-extracted as new register documents are published — continuously during sitting periods."
          methodologyHref="#method-and-caveats"
          reportErrorHref={REPORT_ERROR_HREF}
        />
        <div id="method-and-caveats">
          <CaveatNote />
        </div>
      </div>
    </main>
  );
}
