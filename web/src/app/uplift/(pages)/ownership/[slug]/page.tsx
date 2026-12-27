import { notFound } from "next/navigation";
import { loadOwnershipMap } from "~/app/actions/ownershipDesk";
import {
  loadHolderConnections,
  loadHolderWeekNotices,
  resolveHolderInspector,
} from "~/app/actions/ownershipHolders";
import {
  allNoticesHref,
  readInstitutionPage,
  stakesLargestFirst,
} from "~/app/ownership/[slug]/institution-data";
import { generateMetadata as current } from "~/app/ownership/[slug]/page";
import { HolderConnectionsMap } from "~/@/components/ownership/holders/holder-connections-map";
import {
  connectionsPage,
  holderFundRow,
  holderInspectorContent,
  holderRowFrom,
  marketCapsOf,
} from "~/@/components/ownership/holders/holder-tree";
import { OwnershipReportError } from "~/@/components/ownership/ownership-provenance";
import { HolderLogo } from "~/@/components/ownership/workspace/holder-logo";
import { HolderInspector } from "~/@/components/ownership/workspace/inspectors/holder-inspector";
import { MethodDisclosure } from "~/@/components/ownership/workspace/method-disclosure";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Bench } from "~/@/components/uplift/people/bench";
import { KindTag, MoreRows } from "~/@/components/uplift/people/bits";
import { FileHoldingsTable, HoldingsTable, NoticesTable } from "~/@/components/uplift/people/ownership-tables";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { ButtonLink, Section, TextLink } from "~/@/components/uplift/primitives";
import { formatAmount } from "~/@/lib/fundamentals/format";
import { graphHref } from "~/@/lib/ownership/graph-links";
import { isInstitutionSlug, kindInfo } from "~/@/lib/ownership/kinds";
import { fileHoldingRow, holdingRow, noticeRow } from "~/@/lib/ownership/rows";
import { traderHref, tradersForHolder } from "~/@/lib/ownership/traders";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { withShareImage } from "~/@/lib/uplift/share-image";
import type { OwnershipFund } from "~/gen/shorts/v1alpha1/ownership_pb";

/** `/ownership/[slug]` in the uplift: what one institution holds. The current one is app/ownership/[slug]/page.tsx. */

export async function generateMetadata(props: Parameters<typeof current>[0]) {
  return withShareImage(await current(props), { alt: "An institution's ASX holdings, on Shorted" });
}

export const revalidate = 86400;
export const dynamicParams = true;
/** None at build time: the first visitor of each makes it. */
export function generateStaticParams(): Array<{ slug: string }> {
  return [];
}

/** Each list's rows before "Show all". The rest stay in the HTML. */
const SHOWN = 10;

export default async function InstitutionPage({ params }: { params: Promise<{ slug: string }> }) {
  const slug = (await params).slug;
  if (!isInstitutionSlug(slug)) notFound();
  const data = await readInstitutionPage(slug);
  const inst = data?.institution;
  if (!data || !inst) notFound();

  // As the current page: a desk that did not answer leaves the map without widths, not the page without data.
  const desk = await loadOwnershipMap({});
  const caps = desk.ok ? marketCapsOf(desk.stocks) : null;
  const weekNotices = await loadHolderWeekNotices(inst.slug, desk.ok ? desk.asOf : "");
  const holder = holderRowFrom(inst);
  const connections = connectionsPage(holder, data.positions, caps, data.funds.map(holderFundRow));
  const inspector = holderInspectorContent(holder, connections.positions, null, connections.funds, weekNotices);

  const info = kindInfo(inst.kind);
  const stakes = stakesLargestFirst(data.positions, caps).map(holdingRow);
  const files = data.fundHoldings.map(fileHoldingRow);
  const products = [
    ...data.funds.filter((fund) => fund.fundType === "super_fund"),
    ...data.funds.filter((fund) => fund.fundType === "etf"),
  ];
  const website = safeExternalHref(inst.website);
  const people = tradersForHolder(inst.slug);

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbStructuredData
        items={[
          { label: "Ownership", href: "/ownership" },
          { label: inst.name, href: `/ownership/${inst.slug}` },
        ]}
      />

      <PageHead
        crumbs={[{ label: "Ownership", href: "/ownership" }, { label: inst.name }]}
        kicker={info.label}
        title={inst.name}
        mark={<HolderLogo name={inst.name} kind={inst.kind} website={inst.website} holderKey={inst.slug} size={28} />}
        lead={
          <>
            {inst.description || info.note}
            {website && (
              <>
                {" "}
                <a className="sh-lnk" href={website} target="_blank" rel="noopener noreferrer">
                  Website
                </a>
              </>
            )}
          </>
        }
        actions={
          <>
            {people.map((person) => (
              <ButtonLink key={person.slug} href={traderHref(person)} icon="user">
                {person.name}, trader profile
              </ButtonLink>
            ))}
            <ButtonLink href={graphHref("institution", inst.slug)} iconRight="arrow-right">
              Explore ownership graph
            </ButtonLink>
          </>
        }
      />

      <FigureStrip
        label="Summary"
        items={[
          { label: "Current stakes of 5%+", value: inst.substantialPositions },
          { label: "Notices read", value: inst.notices },
          { label: "Latest notice", value: inst.latestNoticeDate || "n/a" },
          {
            label: inst.hasAum ? "Total assets (APRA)" : "Listed funds",
            value: inst.hasAum
              ? formatAmount(inst.aumAud, "AUD")
              : inst.hasFundsSize
                ? formatAmount(inst.fundsSizeAud, "AUD")
                : "n/a",
            sub: inst.hasAum && inst.aumAsAt ? `as at ${inst.aumAsAt}` : undefined,
          },
        ]}
      />

      <Section id="stakes" title="Substantial holdings">
        {stakes.length === 0 ? (
          <p className="sh-people-note">
            No current substantial holding on record: no notice read leaves {inst.name} with 5% or more of an ASX
            company.
          </p>
        ) : (
          <>
            <HoldingsTable
              rows={stakes.slice(0, SHOWN)}
              holder={inst.name}
              caption={`${inst.name}'s current substantial holdings`}
            />
            <MoreRows
              total={stakes.length}
              limit={SHOWN}
              rest={
                <HoldingsTable
                  rows={stakes.slice(SHOWN)}
                  holder={inst.name}
                  caption={`${inst.name}'s other current substantial holdings`}
                />
              }
            />
          </>
        )}
      </Section>

      <Bench
        inspector={
          <HolderInspector
            initial={inspector}
            defaultKey={inst.slug}
            fixedKey={inst.slug}
            resolve={resolveHolderInspector}
          />
        }
      >
        <HolderConnectionsMap
          defaultKey={inst.slug}
          fixedKey={inst.slug}
          initial={connections}
          loadConnections={loadHolderConnections}
        />
      </Bench>

      {files.length > 0 && (
        <Section
          id="files"
          title="From its holdings files"
          sub={`The largest ASX holdings, by value, in the latest holdings files ${inst.name} publishes${
            inst.kind === "super_fund" ? " (one investment option, not the whole fund)" : ""
          }.`}
        >
          <FileHoldingsTable rows={files.slice(0, SHOWN)} caption={`${inst.name}'s largest disclosed ASX holdings`} />
          <MoreRows
            total={files.length}
            limit={SHOWN}
            rest={
              <FileHoldingsTable rows={files.slice(SHOWN)} caption={`${inst.name}'s other disclosed ASX holdings`} />
            }
          />
          {data.fundHoldingsTotal > files.length && (
            <p className="sh-people-note">
              {`The largest ${files.length.toLocaleString("en-AU")} of ${data.fundHoldingsTotal.toLocaleString("en-AU")} ASX holdings in its files.`}
            </p>
          )}
        </Section>
      )}

      {products.length > 0 && (
        <Section id="products" title="Products">
          <Products funds={products.slice(0, SHOWN)} label={`${inst.name}'s products`} />
          <MoreRows
            total={products.length}
            limit={SHOWN}
            rest={<Products funds={products.slice(SHOWN)} label={`${inst.name}'s other products`} />}
          />
        </Section>
      )}

      <Section
        id="history"
        title="Notices"
        sub={
          inst.notices > data.notices.length
            ? `The newest ${data.notices.length.toLocaleString("en-AU")} of ${inst.notices.toLocaleString("en-AU")} notices on record.`
            : undefined
        }
      >
        {inst.notices > 0 && (
          <p>
            <TextLink href={allNoticesHref(inst.slug)} rel="nofollow">
              All notices
            </TextLink>
          </p>
        )}
        <NoticesTable
          rows={data.notices.slice(0, SHOWN).map((notice) => noticeRow(notice, false))}
          showHolder={false}
          caption={`${inst.name}'s substantial holding notices`}
        />
        <MoreRows
          total={data.notices.length}
          limit={SHOWN}
          rest={
            <NoticesTable
              rows={data.notices.slice(SHOWN).map((notice) => noticeRow(notice, false))}
              showHolder={false}
              caption={`${inst.name}'s other substantial holding notices`}
            />
          }
        />
      </Section>

      <div className="sh-kept">
        <MethodDisclosure
          extra={[
            <div key="kind" className="flex items-center gap-2">
              <KindTag kind={inst.kind} />
              <span>{info.note}</span>
            </div>,
            <p key="report">
              <OwnershipReportError subject={`Ownership data: ${inst.name}`} />
            </p>,
          ]}
        />
      </div>
    </main>
  );
}

/** The institution's own funds and ETFs: code, name, and size where it is stated. */
function Products({ funds, label }: { funds: readonly OwnershipFund[]; label: string }) {
  return (
    <ul className="sh-people-products" aria-label={label}>
      {funds.map((fund) => (
        <li key={fund.fundKey}>
          <span>
            {fund.asxCode && <b className="sh-num">{fund.asxCode} </b>}
            {fund.name}
          </span>
          <span className="sh-num">{fund.hasSize ? formatAmount(fund.sizeAud, "AUD") : ""}</span>
        </li>
      ))}
    </ul>
  );
}
