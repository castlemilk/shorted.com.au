import type { Metadata } from "next";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import { GraphIndex } from "~/@/components/ownership/graph/graph-index";
import { GraphSearch } from "~/@/components/ownership/graph/graph-search";
import { OwnershipPaths } from "~/@/components/ownership/graph/ownership-paths";
import { InvestorThumbnail } from "~/@/components/ownership/traders/investor-thumbnail";
import { graphHref, GRAPH_PATH } from "~/@/lib/ownership/graph-links";
import { investorHref } from "~/@/lib/ownership/australian-investors";
import { registerHref, institutionHref } from "~/@/lib/ownership/kinds";
import { directorHref, traderHref } from "~/@/lib/ownership/traders";
import { stockTabHref } from "~/@/lib/stocks/stock-tabs";
import { pageTitle, sectionTitle } from "~/@/lib/typography";
import { graphNodeLabel } from "~/server/traders/ownership-graph";
import { formatIsoDate } from "~/@/lib/strategies/format";
import { readGraphPage, readNode, type Connection, type GraphParams } from "./graph-data";

export const revalidate = 21600;
export const dynamicParams = true;
export function generateStaticParams(): Array<{ node: string[] }> {
  return [];
}
type Props = { params: GraphParams };
const link =
  "inline-flex min-h-10 items-center gap-1 text-sm text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary";
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  if (!(await params).node?.length)
    return {
      title: "Australian ownership graph",
      alternates: { canonical: "https://shorted.com.au" + GRAPH_PATH },
    };
  const { focus } = await readNode(params);
  // Arbitrary per-stock holder strings (`account` nodes) are unbounded and thin;
  // keep them browsable and followed without flooding the search index.
  return {
    title: focus.name + " ownership graph",
    alternates: {
      canonical: "https://shorted.com.au" + graphHref(focus.kind, focus.id),
    },
    ...(focus.kind === "account"
      ? { robots: { index: false, follow: true } }
      : {}),
  };
}

function ConnectionList({
  title,
  rows,
}: {
  title: string;
  rows: Connection[];
}) {
  if (!rows.length) return null;
  const render = (r: Connection) => (
    <li
      key={r.key}
      className="grid min-w-0 items-baseline gap-x-4 gap-y-1 border-t py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
    >
      <Link
        prefetch={false}
        href={r.href}
        className="inline-flex min-w-0 items-center gap-2 break-words text-sm font-medium hover:text-primary hover:underline"
      >
        {r.personSlug && (
          <InvestorThumbnail slug={r.personSlug} size="directory" />
        )}
        {r.name}
      </Link>
      <span className="min-w-0 break-words text-xs text-muted-foreground">
        {r.detail}
      </span>
      <span className="flex flex-wrap items-baseline gap-x-3 text-xs">
        {r.date && <time dateTime={r.date}>{formatIsoDate(r.date)}</time>}
        {r.source && (
          <a
            href={r.source}
            className="text-primary underline underline-offset-4"
          >
            {r.document ?? "Source"} ↗
          </a>
        )}
      </span>
    </li>
  );
  return (
    <section aria-label={title} className="min-w-0 space-y-2">
      <h2 className={sectionTitle}>{title}</h2>
      <ul>{rows.slice(0, 6).map(render)}</ul>
      {rows.length > 6 && (
        <details className="border-t text-sm">
          <summary className="cursor-pointer py-2 text-primary">
            Show {rows.length - 6} more
          </summary>
          <ul>{rows.slice(6).map(render)}</ul>
        </details>
      )}
    </section>
  );
}
export default async function OwnershipGraphPage({ params }: Props) {
  if (!(await params).node?.length) return <GraphIndex />;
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
  return (
    <DashboardLayout fullWidth>
      <div className="mx-auto w-full min-w-0 max-w-[90rem] space-y-4 px-0 sm:space-y-5">
        <Link
          href={GRAPH_PATH}
          prefetch={false}
          className="inline-flex min-h-8 items-center gap-1 text-sm text-muted-foreground sm:hidden"
        >
          ← Ownership graph
        </Link>
        <Breadcrumbs
          className="max-sm:hidden"
          prefetch={false}
          items={[
            { label: "Ownership", href: "/ownership" },
            { label: "Connections", href: "/ownership/connections" },
            { label: "Ownership graph", href: GRAPH_PATH },
            { label: focus.name, href: self },
          ]}
        />
        <header className="grid items-end gap-x-6 gap-y-3 sm:grid-cols-[minmax(0,1fr)_minmax(14rem,22rem)]">
          <div className="flex min-w-0 items-center gap-3 sm:gap-5">
            {focus.kind === "person" && (
              <InvestorThumbnail slug={focus.id} size="focus" />
            )}
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">
                {graphNodeLabel[focus.kind]}
                {stockCode || accountIssuer
                  ? " · ASX:" + (stockCode || accountIssuer)
                  : ""}
              </p>
              <h1 className={pageTitle + " mt-1 break-words"}>{focus.name}</h1>
            </div>
          </div>
          <GraphSearch key={self} items={searchItems} />
        </header>
        <div className="space-y-1">
          {caption && (
            <p className="max-w-[85ch] text-pretty text-sm text-muted-foreground">
              {caption}
            </p>
          )}
          <nav aria-label="Related records" className="flex flex-wrap gap-x-5">
            {stockCode && (
              <>
                <Link
                  className={link}
                  prefetch={false}
                  aria-label="Company profile"
                  href={stockTabHref(stockCode, "company")}
                >
                  Company<span className="hidden sm:contents"> profile</span>
                </Link>
                <Link
                  className={link}
                  prefetch={false}
                  aria-label="Ownership register"
                  href={registerHref(stockCode)}
                >
                  <span className="hidden sm:contents">Ownership register</span>
                  <span className="sm:hidden">Register</span>
                </Link>
                <Link
                  className={link}
                  prefetch={false}
                  href={directorHref(stockCode)}
                >
                  Director filings
                </Link>
              </>
            )}
            {accountIssuer && (
              <Link
                href={graphHref("company", accountIssuer)}
                prefetch={false}
                className={link}
              >
                ASX:{accountIssuer} ownership graph
              </Link>
            )}
            {(profile ?? manager) && (
              <Link
                className={link}
                prefetch={false}
                href={
                  profile ? investorHref(profile.slug) : traderHref(manager!)
                }
              >
                Investor profile
              </Link>
            )}
            {focus.kind === "institution" && (
              <Link
                className={link}
                prefetch={false}
                href={institutionHref(focus.id)!}
              >
                Institution profile
              </Link>
            )}
            {rows[0] &&
              (focus.kind === "account" || focus.kind === "organisation") && (
                <a href={rows[0].identitySource} className={link}>
                  Identity source{" "}
                  <ArrowUpRight aria-hidden="true" className="size-3" />
                </a>
              )}
          </nav>
        </div>
        {rows.length > 0 && <OwnershipPaths focus={focus} rows={rows} />}
        <ConnectionList
          title="People at this institution"
          rows={relatedPeople}
        />
        <ConnectionList title="Notices for this filed name" rows={history} />
        <ConnectionList title="Reporting institution" rows={managed} />
        <ConnectionList
          title={
            hasInstitution
              ? "Companies in holding notices"
              : "Substantial holding notices"
          }
          rows={institutions}
        />
        <ConnectionList
          title="Directors named in interest changes"
          rows={directorRows}
        />
        <ConnectionList
          title="Fund managers reporting this stock"
          rows={fundFiles}
        />
        <ConnectionList title="Investment products" rows={funds} />
        {stockCode && !directors && (
          <p role="status" className="text-sm text-muted-foreground">
            Director filings are temporarily unavailable.
          </p>
        )}
        {(stockCode || accountIssuer) && !stock?.summary ? (
          <p role="status" className="text-sm text-muted-foreground">
            The notice and fund registers are temporarily unavailable.
          </p>
        ) : null}
        {!rows.length &&
          !institutions.length &&
          !history.length &&
          !fundFiles.length &&
          !funds.length &&
          !managed.length &&
          !relatedPeople.length &&
          !directorRows.length && (
            <p className="text-sm text-muted-foreground">
              No named ownership connections in the available records.
            </p>
          )}
      </div>
    </DashboardLayout>
  );
}
