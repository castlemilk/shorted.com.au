import { bailOnEmptyRender } from "~/app/actions/config";
import { getOwnershipOverview, listInstitutions } from "~/app/actions/getOwnership";
import {
  loadFundPositionChanges,
  loadInspector,
  loadOwnershipActivity,
  loadOwnershipFlows,
  loadOwnershipMap,
  loadStockFundSeries,
  loadStockPanel,
} from "~/app/actions/ownershipDesk";
import {
  DESCRIPTION,
  HUB_URL,
  LLM_SOURCE,
  REPORT_SUBJECT,
  TITLE,
  count,
  ownershipHub,
  recordLabel,
} from "~/app/ownership/hub-data";
import { metadata as current } from "~/app/ownership/page";
import { DeskToolbar } from "~/@/components/ownership/desk/desk-toolbar";
import { FundPositions } from "~/@/components/ownership/desk/fund-positions";
import { MovementHeatmap } from "~/@/components/ownership/desk/movement-heatmap";
import { OwnershipFlows } from "~/@/components/ownership/desk/ownership-flows";
import { OwnershipMap } from "~/@/components/ownership/desk/ownership-map";
import {
  trimActivityForClient,
  trimFlowsForClient,
  trimMapForClient,
} from "~/@/components/ownership/desk/trim-desk-payload";
import { OwnershipPlate } from "~/@/components/ownership/ownership-plate";
import { OwnershipReportError, OwnershipSourceLines } from "~/@/components/ownership/ownership-provenance";
import { WithheldBreakdown } from "~/@/components/ownership/withheld-breakdown";
import { Inspector } from "~/@/components/ownership/workspace/inspector";
import { MethodDisclosure } from "~/@/components/ownership/workspace/method-disclosure";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Bench } from "~/@/components/uplift/people/bench";
import { PageTiles, Pane, type PageTile } from "~/@/components/uplift/people/bits";
import { Disclosure, FigureStrip, Section, TextLink } from "~/@/components/uplift/primitives";
import { NOT_AVAILABLE } from "~/@/lib/fundamentals/format";
import { TRADERS_PATH } from "~/@/lib/ownership/traders";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/ownership` in the uplift: who owns the ASX. The current one is app/ownership/page.tsx. */

export const metadata = withShareImage(current, { alt: "Who owns the ASX, on Shorted" });

// As app/ownership/page.tsx.
export const revalidate = 21600;

const PAGES: readonly PageTile[] = [
  { href: "/ownership/stocks", title: "By stock", body: "Every stock with a current substantial holder.", icon: "company" },
  { href: "/ownership/holders", title: "Holders", body: "What each institution, organisation and person discloses.", icon: "institution" },
  { href: "/ownership/changes", title: "Changes", body: "Two reported snapshots of a fund, and the newest notices.", icon: "refresh" },
  { href: "/ownership/funds", title: "Funds", body: "The holdings in the latest files of the index funds and super options tracked.", icon: "pie" },
  { href: "/ownership/notices", title: "Notices", body: "Substantial holding notices, newest release first.", icon: "docs" },
  { href: TRADERS_PATH, title: "Traders", body: "Investment managers, directors and named investors.", icon: "user" },
];

// The pane's height from `lg`, where two stand side by side, as on the current desk.
const FIRST_ROW = "min-w-0 lg:flex lg:h-[400px] lg:flex-col lg:overflow-hidden";
const SECOND_ROW = "min-w-0 lg:h-[300px] lg:overflow-hidden";

export default async function OwnershipPage() {
  const [overview, directory, map, flows, activity, funds] = await Promise.all([
    getOwnershipOverview(),
    listInstitutions("", "", 200, 0),
    loadOwnershipMap({}),
    loadOwnershipFlows({}),
    loadOwnershipActivity({}),
    loadFundPositionChanges({}),
  ]);
  // As the current page: a failed read, or a record not filled yet, shortens this render's life.
  const empty = !overview || (overview.noticesParsed === 0 && overview.superFunds === 0);
  const deskOk = map.ok && flows.ok && activity.ok && funds.ok;
  if (empty || !deskOk || directory === undefined) await bailOnEmptyRender();
  const hub = ownershipHub({ overview, directory, map, activity });

  if (empty) {
    return (
      <main id="content" className="sh-page sh-page--flat">
        <PageHead kicker="Ownership" title="Who owns the ASX" />
        <p className="sh-people-note" role="status">
          {overview
            ? "Ownership data is not available yet. It is collected once a day from ASX substantial holding notices, APRA, ASX's investment products report and the funds' own holdings files. Check back later today."
            : "The register could not be read just now. Nothing here is missing from it: this is our end. Reload the page in a minute."}
        </p>
        <div className="sh-kept sh-people-notes">
          <MethodDisclosure />
          <p className="sh-people-note">
            <OwnershipReportError subject={REPORT_SUBJECT} />
          </p>
        </div>
      </main>
    );
  }

  const of = (text: string, dates: string) => (dates ? `${text}, ${dates}` : text);
  return (
    <main id="content" className="sh-page sh-page--flat" data-public-document="ownership-hub-v1">
      <JsonLd data={hub.jsonLd} />
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={HUB_URL}
        dataSource={LLM_SOURCE}
        dataFrequency="daily"
        keywords={["substantial holders", "super fund holdings", "index fund ownership", "hedge funds"]}
        lastUpdated={hub.asOf || undefined}
      />

      <PageHead
        kicker="Ownership"
        title="Who owns the ASX"
        lead="Explore the market. Follow the connections. Inspect the changes."
      />

      <Bench
        inspector={<Inspector resolve={loadInspector} emptyText="Select a company to inspect its holding." />}
      >
        <div className="flex flex-col gap-6">
          <DeskToolbar
            plate={<OwnershipPlate items={hub.plate} />}
            stocks={map.ok ? map.stocks.map(({ code, name }) => ({ code, name })) : []}
            holders={hub.institutions.map(({ slug, name }) => ({ slug, name }))}
          />
          <div className="sh-people-pair">
            <Pane id="desk-map" title="Market map" href="/ownership/map">
              <div className={FIRST_ROW}>
                <OwnershipMap
                  initial={trimMapForClient(map)}
                  loadMap={loadOwnershipMap}
                  loadPanel={loadStockPanel}
                  basePath="/ownership"
                  variant="compact"
                  sort="changed"
                />
              </div>
            </Pane>
            <Pane id="desk-flows" title="Disclosed exposure" href="/ownership/connections">
              <div className={FIRST_ROW}>
                <OwnershipFlows
                  initial={trimFlowsForClient(flows, { compact: true })}
                  loadFlows={loadOwnershipFlows}
                  basePath="/ownership"
                  variant="compact"
                />
              </div>
            </Pane>
            <Pane id="desk-movement" title="Notice activity" href="/ownership/activity">
              <div className={SECOND_ROW}>
                <MovementHeatmap
                  initial={trimActivityForClient(activity, { compact: true })}
                  loadActivity={loadOwnershipActivity}
                  basePath="/ownership"
                  variant="compact"
                  sort="changed"
                />
              </div>
            </Pane>
            {/* It draws its own title, a link to the map's index lens. */}
            <section className="sh-card sh-people-pane" aria-label="Index fund positions">
              <div className="min-w-0 lg:h-[340px] lg:overflow-hidden">
                <FundPositions
                  initial={funds}
                  loadPositions={loadFundPositionChanges}
                  loadSeries={loadStockFundSeries}
                  variant="compact"
                />
              </div>
            </section>
          </div>
        </div>
      </Bench>

      <PageTiles label="Ownership pages" tiles={PAGES} />

      <Section id="coverage" title="What these figures cover">
        <FigureStrip
          label="Coverage"
          items={[
            {
              label: "Notices read",
              value: overview ? count(overview.noticesParsed) : NOT_AVAILABLE,
              sub: [
                hub.asOf ? `to ${hub.asOf}` : "",
                hub.thisWeek === undefined ? "" : `${count(hub.thisWeek)} released this week`,
              ]
                .filter(Boolean)
                .join(", "),
            },
            {
              label: hub.outcomes.length > 0 ? "Notices withheld" : "Documents not parsed",
              value: count(hub.withheld),
              sub: [
                hub.setAside > 0 ? `${count(hub.setAside)} set aside` : "",
                hub.attempted > 0 ? `of ${count(hub.attempted)} documents attempted` : "",
              ]
                .filter(Boolean)
                .join(", "),
            },
            {
              label: "Index funds tracked",
              value: hub.indexFiles > 0 ? count(hub.indexFiles) : NOT_AVAILABLE,
              sub:
                hub.indexFiles > 0
                  ? of(
                      hub.etfsAustralianEquity > 0
                        ? `of ${count(hub.etfsAustralianEquity)} Australian-equity ETFs`
                        : `of ${count(hub.etfs)} ASX ETFs`,
                      hub.indexDates ? `files ${hub.indexDates}` : "",
                    )
                  : undefined,
            },
            {
              label: "Super funds tracked",
              value: hub.superOptions > 0 ? count(hub.superOptions) : NOT_AVAILABLE,
              sub:
                hub.superOptions > 0
                  ? of(`of ${count(hub.superFunds)} APRA super funds, one option each`, hub.superDates)
                  : undefined,
            },
          ]}
        />
        {hub.outcomes.length > 0 && (
          <Disclosure title="Withheld notices by outcome">
            <div className="sh-kept">
              <WithheldBreakdown outcomes={hub.outcomes} />
            </div>
          </Disclosure>
        )}
        <nav aria-label="Records">
          <ul className="sh-people-links">
            {hub.records.map((record) => (
              <li key={record.name}>
                <TextLink href={record.href}>{recordLabel(record.name, record.count)}</TextLink>
              </li>
            ))}
          </ul>
        </nav>
        <div className="sh-kept sh-people-notes">
          <MethodDisclosure extra={[<OwnershipSourceLines key="sources" lines={hub.sourceLines} />]} />
          <p className="sh-people-note">
            <OwnershipReportError subject={REPORT_SUBJECT} />
          </p>
        </div>
      </Section>
    </main>
  );
}
