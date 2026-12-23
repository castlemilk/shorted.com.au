import Link from "next/link";
import { generateMetadata as current } from "~/app/ownership/connections/explore/[[...node]]/page";
import {
  readGraphPage,
  type Connection,
  type GraphParams,
} from "~/app/ownership/connections/explore/[[...node]]/graph-data";
import { STARTING_POINTS, graphIndex } from "~/@/components/ownership/graph/graph-index-data";
import { GraphSearch } from "~/@/components/ownership/graph/graph-search";
import { OwnershipPaths } from "~/@/components/ownership/graph/ownership-paths";
import { InvestorThumbnail } from "~/@/components/ownership/traders/investor-thumbnail";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Icon, Section, TextLink } from "~/@/components/uplift/primitives";
import { StockLogo } from "~/@/components/uplift/stock-logo";
import { investorHref } from "~/@/lib/ownership/australian-investors";
import { GRAPH_PATH, graphHref } from "~/@/lib/ownership/graph-links";
import { institutionHref, registerHref } from "~/@/lib/ownership/kinds";
import { directorHref, traderHref } from "~/@/lib/ownership/traders";
import { stockTabHref } from "~/@/lib/stocks/stock-tabs";
import { formatIsoDate } from "~/@/lib/strategies/format";
import { withShareImage } from "~/@/lib/uplift/share-image";
import { graphNodeLabel, localGraphNode } from "~/server/traders/ownership-graph";

/**
 * `/ownership/connections/explore` in the uplift: the ownership graph, and each company,
 * institution, person and filed name on it. The current one is
 * app/ownership/connections/explore/[[...node]]/page.tsx.
 */
export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), { alt: "Who owns the ASX, on Shorted", from: "/ownership" });
}

// As the current page.
export const revalidate = 21600;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it. */
export function generateStaticParams(): Array<{ node: string[] }> {
  return [];
}

const CRUMBS = [
  { label: "Ownership", href: "/ownership" },
  { label: "Connections", href: "/ownership/connections" },
];

export default async function OwnershipGraphPage({ params }: { params: GraphParams }) {
  if (!(await params).node?.length) return <GraphHome />;
  const {
    focus,
    stock,
    manager,
    directors,
    rows,
    profile,
    stockCode,
    accountIssuer,
    hasInstitution,
    institutions,
    history,
    fundFiles,
    managed,
    relatedPeople,
    funds,
    directorRows,
    self,
    caption,
    searchItems,
  } = await readGraphPage(params);
  const lists = [
    { title: "People at this institution", rows: relatedPeople },
    { title: "Notices for this filed name", rows: history },
    { title: "Reporting institution", rows: managed },
    {
      title: hasInstitution ? "Companies in holding notices" : "Substantial holding notices",
      rows: institutions,
    },
    { title: "Directors named in interest changes", rows: directorRows },
    { title: "Fund managers reporting this stock", rows: fundFiles },
    { title: "Investment products", rows: funds },
  ];
  const code = stockCode || accountIssuer;

  return (
    <main id="content" className="sh-page sh-page--flat">
      <PageHead
        crumbs={[...CRUMBS, { label: "Ownership graph", href: GRAPH_PATH }, { label: focus.name }]}
        kicker={`${graphNodeLabel[focus.kind]}${code ? ` · ASX:${code}` : ""}`}
        title={focus.name}
        mark={
          focus.kind === "person" ? (
            <InvestorThumbnail slug={focus.id} size="focus" />
          ) : (
            stockCode && <StockLogo code={stockCode} size={44} />
          )
        }
        lead={caption}
        actions={
          <div className="sh-kept sh-people-find">
            <GraphSearch key={self} items={searchItems} />
          </div>
        }
      />
      <nav aria-label="Related records">
        <ul className="sh-people-links">
          {stockCode && (
            <>
              <li>
                <TextLink href={stockTabHref(stockCode, "company")}>Company profile</TextLink>
              </li>
              <li>
                <TextLink href={registerHref(stockCode)}>Ownership register</TextLink>
              </li>
              <li>
                <TextLink href={directorHref(stockCode)}>Director filings</TextLink>
              </li>
            </>
          )}
          {accountIssuer && (
            <li>
              <TextLink href={graphHref("company", accountIssuer)}>ASX:{accountIssuer} ownership graph</TextLink>
            </li>
          )}
          {profile ? (
            <li>
              <TextLink href={investorHref(profile.slug)}>Investor profile</TextLink>
            </li>
          ) : (
            manager && (
              <li>
                <TextLink href={traderHref(manager)}>Investor profile</TextLink>
              </li>
            )
          )}
          {focus.kind === "institution" && (
            <li>
              <TextLink href={institutionHref(focus.id) ?? "/ownership/holders"}>Institution profile</TextLink>
            </li>
          )}
          {rows[0] && (focus.kind === "account" || focus.kind === "organisation") && (
            <li>
              <a className="sh-lnk" href={rows[0].identitySource}>
                Identity source
              </a>
            </li>
          )}
        </ul>
      </nav>

      {rows.length > 0 && (
        <div className="sh-kept sh-graph">
          <OwnershipPaths focus={focus} rows={rows} />
        </div>
      )}
      {lists.map((list) => list.rows.length > 0 && <Connections key={list.title} {...list} />)}

      {stockCode && !directors && (
        <p className="sh-people-note" role="status">
          Director filings are temporarily unavailable.
        </p>
      )}
      {code && !stock?.summary && (
        <p className="sh-people-note" role="status">
          The notice and fund registers are temporarily unavailable.
        </p>
      )}
      {rows.length === 0 && lists.every((list) => list.rows.length === 0) && (
        <p className="sh-people-note">No named ownership connections in the available records.</p>
      )}
    </main>
  );
}

const SHOWN = 6;

function Connections({ title, rows }: { title: string; rows: Connection[] }) {
  return (
    <Section id={title.toLowerCase().replaceAll(" ", "-")} title={title}>
      <div>
        <ConnectionRows rows={rows.slice(0, SHOWN)} label={title} />
        {rows.length > SHOWN && (
          <details className="sh-people-more">
            <summary>Show {rows.length - SHOWN} more</summary>
            <ConnectionRows rows={rows.slice(SHOWN)} label={`${title}, more`} />
          </details>
        )}
      </div>
    </Section>
  );
}

function ConnectionRows({ rows, label }: { rows: Connection[]; label: string }) {
  return (
    <ul className="sh-people-conns" aria-label={label}>
      {rows.map((row) => (
        <li key={row.key}>
          <Link href={row.href} prefetch={false}>
            {row.personSlug && <InvestorThumbnail slug={row.personSlug} size="directory" />}
            {row.name}
          </Link>
          <span>{row.detail}</span>
          <span>
            {row.date && (
              <time className="sh-num" dateTime={row.date}>
                {formatIsoDate(row.date)}
              </time>
            )}
            {row.source && (
              <a className="sh-lnk" href={row.source}>
                {row.document ?? "Source"}
              </a>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The graph with no one chosen: a search, three paths to start from and every company on it. */
async function GraphHome() {
  const { searchItems, issuers, peopleCount } = await graphIndex();
  const paths = STARTING_POINTS.flatMap(([code, slug, organisation]) => {
    const company = localGraphNode("company", code);
    const person = localGraphNode("person", slug);
    const vehicle = localGraphNode("organisation", organisation);
    return company && person && vehicle ? [{ code, company, person, vehicle }] : [];
  });
  return (
    <main id="content" className="sh-page sh-page--flat">
      <PageHead
        crumbs={[...CRUMBS, { label: "Ownership graph" }]}
        kicker="Ownership"
        title="Ownership graph"
        lead={`${peopleCount} named investor profiles across ${issuers.length} ASX issuers. Follow a holding to its account and the filing that names it.`}
        actions={
          <div className="sh-kept sh-people-find">
            <GraphSearch items={searchItems} />
          </div>
        }
      />
      <Section id="paths" title="Company ownership paths">
        <ul className="sh-people-paths">
          {paths.map(({ code, company, person, vehicle }) => (
            <li key={code}>
              <Link href={graphHref(company.kind, company.id)} prefetch={false}>
                <StockLogo code={code} size={32} />
                <span>
                  <b className="sh-num">{code}</b> {company.name}
                </span>
              </Link>
              <Icon name="arrow-right" size={16} />
              <Link href={graphHref(person.kind, person.id)} prefetch={false}>
                <InvestorThumbnail slug={person.id} size="directory" />
                <span>{person.name}</span>
              </Link>
              <Icon name="arrow-right" size={16} />
              <Link href={graphHref(vehicle.kind, vehicle.id)} prefetch={false}>
                <span>{vehicle.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
      <Section id="companies" title="Browse companies">
        <ul className="sh-people-stocks">
          {issuers.map((code) => (
            <li key={code}>
              <Link href={graphHref("company", code)} prefetch={false} className="sh-stockcell">
                <StockLogo code={code} size={28} />
                <span className="sh-stockcell-text">
                  <b>{code}</b>
                  <span>{localGraphNode("company", code)?.name}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </Section>
    </main>
  );
}
