import type { Metadata } from "next";
import { type ReactNode } from "react";
import { toDate } from "@/lib/politics/timestamp";
import Link from "next/link";

import { DashboardLayout } from "~/@/components/layouts/dashboard-layout";
import { LLMMeta } from "@/components/seo/llm-meta";
import {
  CaveatNote,
  CoverageNote,
  DeclaredEntity,
  SourceLine,
} from "@/components/politicians/compliance";
import {
  PartyTileStyles,
  partyMonogram,
  partyTileClass,
} from "@/components/politicians/party-mark";
// The component only. NEVER import a plain value from a "use client" module
// here: a server component receives a client-reference proxy for it and throws
// "Cannot access <prop>.valueOf on the server" during the prerender.
import { PoliticianRegisterTable } from "@/components/politicians/politician-register-table";
import { RegisterHeatmap } from "@/components/politicians/register-heatmap";
import { AboutThisData } from "@/components/politicians/explorer/about-this-data";
import { CountDonut } from "@/components/politicians/explorer/count-donut";
import { CountTile } from "@/components/politicians/explorer/count-tile";
import { PoliticiansSectionNav } from "@/components/politicians/explorer/section-nav";
import { TopCompanies } from "@/components/politicians/explorer/top-companies";
import {
  getParliamentOverview,
  getPoliticianAnalytics,
  getRegisterExplorer,
  listPoliticianStocks,
  listPoliticians,
  listRegisterChanges,
} from "~/app/actions/getPoliticians";
import { loadPoliticianTable } from "~/app/actions/politicianTable";
import { bailOnEmptyRender } from "~/app/actions/config";
import { pageTitle, sectionTitle, eyebrow } from "@/lib/typography";
import { industryLabel } from "@/lib/industry-placeholder";
import { partyLabel } from "@/lib/politics/party-palette";
import { REGISTER_ITEMS } from "@/lib/politics/register-items";
import { SENATE_REGISTER_GAP_CORPUS } from "@/lib/politics/register-coverage";
import { registerHeatmapProps } from "@/lib/politics/register-heatmap-data";
import { registerItemIcon } from "@/lib/politics/register-item-icons";
import {
  PoliticsIcon,
  SectionIcon,
} from "@/components/politicians/politics-icon";
// The LEAF union, not a group name: "register" and "activity" are groups and do
// not typecheck as an icon.
import type { PoliticsIconName } from "@/components/politicians/politics-icons.generated";
import { REPORT_ERROR_EMAIL } from "@/lib/report-error";
import { RegisterChangeKind } from "~/gen/shorts/v1alpha1/politicians_pb";
import { JsonLd } from "~/@/components/seo/json-ld";

const URL = "https://shorted.com.au/politicians";
const TITLE = "Parliament's Portfolio — What Federal MPs and Senators Declare";
const DESCRIPTION =
  "What Australian federal parliamentarians declare in the Registers of Members' and Senators' Interests: ASX-listed companies, real estate by suburb, and how those declarations change over time. The registers record what is held, never quantity or value.";

/**
 * The APH landing page for the House register.
 *
 * The Senate tables its volumes on a different page, so ONE link cannot serve
 * both registers; this is the entry point APH itself publishes, and every
 * individual row on a profile deep-links the exact document it came from
 * (SourceDocLink). We link, never rehost — §3.1's posture publishes extracted
 * facts, not the source artefacts.
 */
const REGISTER_SOURCE_URL =
  "https://www.aph.gov.au/Senators_and_Members/Members/Register";

/**
 * The licence the API states for this corpus (registerLicence, politicians.go).
 * The fallback is the same claim in the same words the CaveatNote uses, so the
 * band never renders a blank licence line when the rpc is unavailable.
 */
const REGISTER_LICENCE_FALLBACK =
  "Parliamentary material; © Commonwealth of Australia";

const REPORT_ERROR_HREF = `mailto:${REPORT_ERROR_EMAIL}?subject=${encodeURIComponent(
  "Register of Interests data — politicians hub",
)}`;

/**
 * Rows in the first page of the register table.
 *
 * Well inside the handler's clamp (default 50, max 200) and deliberately below
 * its default: this page prerenders the first page into the HTML, and 25 rows
 * of portraits and sparklines is the point where the payload stops paying for
 * itself. Everything past it is fetched on demand.
 */
const HUB_TABLE_PAGE_SIZE = 25;

/*
 * THE TWO LONG LISTS ARE STYLED FROM THEIR CONTAINER, NOT ROW BY ROW.
 *
 * On a server-rendered page every element, class and inline style is sent
 * twice: as HTML, and again in the RSC payload's copy of the tree. Measured
 * 2026-10-21, the roll (491 cards) was 408 KB of HTML and 557 KB of payload,
 * and the most-declared list (200 rows) 103 KB and 154 KB: per card a
 * next/link (a client component to hydrate, for a link that never
 * prefetched), PartyChip's inline-styled tile and half a dozen classed spans.
 * So their rows are bare elements with plain <a href>s, the classes sit once
 * on the list through `[&_…]` variants, the party tile is a class from one
 * stylesheet (<PartyTileStyles>), and each line is one string.
 */
const ROLL_LIST = [
  "mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5",
  "[&>li]:rounded-md [&>li]:border [&>li]:p-2.5",
  "[&_a]:inline-block [&_a]:py-1 [&_a]:text-sm [&_a:hover]:underline",
  "[&_p]:mt-1 [&_p]:flex [&_p]:flex-wrap [&_p]:items-center [&_p]:gap-x-2 [&_p]:text-[11px] [&_p]:text-muted-foreground",
].join(" ");

const MOST_DECLARED_TABLE = [
  "w-full text-sm",
  "[&_tbody_tr]:border-b [&_tbody_tr:last-child]:border-0",
  "[&_tbody_th]:w-40 [&_tbody_th]:py-1.5 [&_tbody_th]:pr-3 [&_tbody_th]:text-left [&_tbody_th]:font-normal",
  "[&_th_a]:font-medium [&_th_a:hover]:underline",
  "[&_th>span]:block [&_th>span]:truncate [&_th>span]:text-[11px] [&_th>span]:text-muted-foreground",
  "[&_td]:py-1.5",
  "[&_td>div]:flex [&_td>div]:items-center [&_td>div]:gap-2 [&_td>div]:text-xs [&_td>div]:tabular-nums [&_td>div]:text-muted-foreground",
  // The bar. CSS width, not a chart library: this is a count, and a plain bar
  // keeps it accessible and bundle-free.
  "[&_td_span]:h-3 [&_td_span]:rounded-sm [&_td_span]:bg-primary/70",
].join(" ");

// Static ISR. The register corpus changes only when the APH crawl re-ingests, so
// the server fetches are KV-cached (getPoliticians.ts) and this route prerenders.
// We deliberately do NOT read searchParams here — doing so silently forces
// dynamic rendering and kills the ISR. Every interactive control on this page
// (the Algolia island, the register table) therefore drives itself client-side.
export const revalidate = 21600;

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    "register of members interests",
    "register of senators interests",
    "MP shareholdings australia",
    "politician stock holdings",
    "parliament declared interests",
    "MP property declarations",
  ],
  alternates: { canonical: URL },
  openGraph: {
    type: "website",
    url: URL,
    title: TITLE,
    description: DESCRIPTION,
    siteName: "Shorted",
    locale: "en_AU",
  },
  twitter: { card: "summary_large_image", creator: "@shorted___" },
};

/**
 * A one-line claim with its full explanation folded underneath.
 *
 * The visible line carries the part a reader must not miss (the "never an
 * amount" class of sentence); the details element holds the how and the why.
 * Everything stays in the server HTML — a crawler and a reader who expands see
 * the same words — the page just stops fronting whole paragraphs of
 * methodology at people who came to read a table.
 */
function FinePrint({
  lead,
  summary,
  children,
}: {
  lead: ReactNode;
  summary: string;
  children: ReactNode;
}) {
  return (
    <div className="text-[11px] leading-relaxed text-muted-foreground">
      {lead ? <p className="max-w-prose">{lead}</p> : null}
      <details className="mt-0.5">
        <summary className="cursor-pointer select-none underline decoration-dotted underline-offset-2 hover:text-foreground">
          {summary}
        </summary>
        <div className="mt-1.5 max-w-prose space-y-1.5">{children}</div>
      </details>
    </div>
  );
}

function StatusCard({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <article className="space-y-1.5 rounded-lg border bg-card p-3">
      <h3 className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {title}
      </h3>
      {children}
    </article>
  );
}

function plural(count: number, singular: string, plural_: string): string {
  return count === 1 ? singular : plural_;
}

/** A movement, stated as a signed count. No colour, no arrow, no verdict. */
function signed(value: number): string {
  return value < 0 ? `−${Math.abs(value)}` : `+${value}`;
}

/**
 * The first value that is actually a count.
 *
 * Not `??`: a ZERO from the first source has to fall through to the second one.
 * The overview and the explorer answer the same question from different views,
 * and either can be cold while the other is healthy.
 */
function firstPositive(...values: (number | undefined)[]): number {
  for (const value of values) {
    if (typeof value === "number" && value > 0) return value;
  }
  return 0;
}

function shortDate(date?: Date): string {
  return date
    ? date.toLocaleDateString("en-AU", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "";
}

export default async function PoliticiansPage() {
  const [
    overview,
    explorer,
    mostHeld,
    people,
    senators,
    analytics,
    table,
    changes,
  ] = await Promise.all([
    getParliamentOverview(),
    getRegisterExplorer(),
    // 200 IS THE RPC'S OWN CLAMP CEILING, and the whole ranked head is wanted:
    // the most-declared section renders the full list inside a fixed-height
    // scroller (top ~10 visible, the rest reached by scrolling), so the fetch
    // size is a completeness question, not a layout one. The request has no
    // offset, so this is the deepest the list can go without a proto change.
    listPoliticianStocks(200, true),
    // 500, NOT 400. The identity layer minted 171 senators (495 rows against
    // the 324 this list was sized for), and a roll that silently stops at 400
    // drops 95 named people out of the only server-rendered index of them.
    // 500 is the handler's own clamp ceiling.
    listPoliticians("", "", "", "", 500, 0),
    // ONE ROW, FOR ITS TOTAL. The chamber split is a coverage fact the hub has
    // to state — the Senate volumes are unread — and stating it needs a count
    // that comes from the data rather than a number typed into the copy.
    listPoliticians("senate", "", "", "", 1, 0),
    getPoliticianAnalytics(14, false),
    loadPoliticianTable({ limit: HUB_TABLE_PAGE_SIZE }),
    listRegisterChanges(8, 0),
  ]);

  // The overview rpc predates the explorer rollups and does not depend on
  // migration 000104, so it stays the liveness gate: if the explorer view is
  // missing or cold the hub still renders everything it had before, rather than
  // bailing the whole page.
  const politicianCount = firstPositive(
    overview?.politicianCount,
    explorer?.politicianCount,
  );
  if (politicianCount === 0) await bailOnEmptyRender();

  // THE OVERVIEW'S AS-AT FIRST, and it is not interchangeable with the
  // explorer's. `overview.as_at` is the newest LODGEMENT date in the corpus —
  // the pinned semantics the SourceLine and the "About this data" band both
  // publish ("Register of Members' and Senators' Interests, as at DATE"). The
  // explorer aggregates a materialized view, so its as-at has read as the
  // refresh clock, and preferring it printed the day of the last rebuild as the
  // day parliament last filed something. It stays as the fallback for a cold
  // overview, never as the first choice.
  const asAt = toDate(overview?.asAt ?? explorer?.asAt);
  const asAtIso = asAt ? asAt.toISOString().slice(0, 10) : "";
  const statedLicence = explorer?.sourceLicence?.trim() ?? "";
  const licence =
    statedLicence.length > 0 ? statedLicence : REGISTER_LICENCE_FALLBACK;

  // The explorer aggregates are only rendered when they carry a category total.
  // A zeroed response (kill switch, cold materialised view, un-applied
  // migration) would otherwise publish "0 declared entries" — an absence claim
  // about every member of parliament at once.
  const itemCounts = explorer?.itemCounts ?? [];
  const hasExplorer = itemCounts.some((item) => item.currentCount > 0);

  const maxCount = Math.max(
    1,
    ...(mostHeld?.stocks ?? []).map((s) => s.politicianCount),
  );
  const mostHeldCount = mostHeld?.stocks?.length ?? 0;
  // The corpus total for the most-declared count line. firstPositive, not `??`:
  // either aggregate source can be cold while the list itself is healthy, and a
  // zero total would misprint the window as the whole register. Falls back to
  // the list's own length, which turns the line into the honest "all N" form.
  const declaredCompanyTotal = firstPositive(
    explorer?.distinctCompanyCount,
    overview?.resolvedListedCount,
    mostHeldCount,
  );
  const maxStatePeople = Math.max(
    1,
    ...(analytics?.states ?? []).map((s) => s.people),
  );

  // THE 30-DAY FIGURE IS UNSIGNED, AND THAT IS THE WHOLE POINT. A change is an
  // entry appearing in or leaving the register; the two directions are counted
  // together and neither is the good half of a pair. Writing it as "+34" would
  // state net growth in holdings, which is not something the register records —
  // and it is not what this number is.
  const changes30d = explorer?.changes30d ?? 0;

  const tiles: {
    count: number;
    label: string;
    icon: PoliticsIconName;
    meta?: string;
    href?: string;
  }[] = hasExplorer
    ? [
        {
          count: politicianCount,
          label: "parliamentarians",
          icon: "parliament",
        },
        {
          count: explorer?.currentDeclaredCount ?? 0,
          label: "entries currently declared",
          icon: "other-interests",
          // Only when there is movement to state. A "0 changes" line under the
          // corpus-scale tile reads as a claim that the registers have stopped,
          // when it usually means we are between crawls.
          meta: changes30d > 0 ? `${changes30d} changes · 30 days` : undefined,
          href: "/politicians/changes",
        },
        {
          count: explorer?.distinctCompanyCount ?? 0,
          label: "ASX-listed companies declared",
          icon: "shareholdings",
          href: "#most-declared",
        },
        // LABELLING: item-3 register ENTRIES, never "properties". Roughly a
        // third of item-3 rows merge two or more addresses into one entry, so
        // this is a floor on what was declared.
        {
          count: explorer?.propertyCount ?? 0,
          label: "declared real-estate entries",
          icon: "real-estate",
        },
        {
          count: explorer?.giftsTravelCount ?? 0,
          label: "gifts & sponsored travel entries",
          icon: "gifts",
          href: "/politicians/gifts",
        },
        {
          count: explorer?.liabilityCount ?? 0,
          label: "declared liabilities entries",
          icon: "liabilities",
        },
      ]
    : [
        {
          count: politicianCount,
          label: "parliamentarians",
          icon: "parliament",
        },
        {
          count: overview?.declaredRowCount ?? 0,
          label: "declared entries",
          icon: "other-interests",
        },
        {
          count: overview?.resolvedListedCount ?? 0,
          label: "ASX-listed companies",
          icon: "shareholdings",
        },
        {
          count: overview?.resolvedSuburbCount ?? 0,
          label: "suburbs with declared property",
          icon: "real-estate",
        },
      ];

  const extracted = explorer?.extractedParliaments ?? [];
  const partial = explorer?.partialParliaments ?? [];
  const pending = explorer?.pendingParliaments ?? [];
  // Funds and trusts the ASX has not classified share "Not Applic" or "Class
  // Pend"; neither is an industry that moves.
  const industryTrends = (explorer?.industryTrends ?? []).filter((t) =>
    industryLabel(t.industry),
  );
  const maxIndustryCount = Math.max(
    1,
    ...industryTrends.map((t) => t.currentCount),
  );

  const donutSegments = itemCounts
    .map((item) => ({
      // The register's own taxonomy, short form. registerItem() carries the
      // form's legal wording as a tooltip elsewhere; a donut legend needs the
      // short label.
      label: REGISTER_ITEMS[item.itemNo]?.label ?? item.itemLabel,
      count: item.currentCount,
      // The category's own icon, so the legend reads the same way the
      // declaration rows and the activity feed do. `undefined` for an item
      // number the taxonomy does not hold — the legend then shows the label
      // alone rather than a stand-in glyph for a category we cannot name.
      icon: registerItemIcon(item.itemNo),
    }))
    .filter((segment) => segment.count > 0)
    .sort((a, b) => b.count - a.count);

  // The Senate half of the roll, from the rpc's own total rather than counted
  // over `roll` — the roll is one page, and a count taken from it would shrink
  // the moment the page size changed.
  const senatorCount = senators?.total ?? 0;

  const roll = people?.politicians ?? [];
  const stateOptions = [
    ...new Set(roll.map((p) => p.stateCode).filter(Boolean)),
  ].sort();
  const partyOptions = [
    ...new Set(roll.map((p) => p.partyAb).filter(Boolean)),
  ].sort((a, b) => partyLabel(a).localeCompare(partyLabel(b)));

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Dataset",
    name: TITLE,
    description: DESCRIPTION,
    url: URL,
    isAccessibleForFree: true,
    creator: {
      "@type": "Organization",
      name: "Shorted",
      url: "https://shorted.com.au",
    },
    spatialCoverage: "Australia",
    // NO `license` HERE, DELIBERATELY.
    //
    // This block declares `creator: Shorted`, so a `license` on it is a
    // machine-readable claim about OUR terms for OUR dataset. It used to point
    // at aph.gov.au's copyright page — which is CC BY-NC-ND 4.0. That asserted
    // a NonCommercial-NoDerivs grant we have no standing to make, on a paid
    // product, and it contradicts the posture the subsystem is actually built
    // on: §3.1 publishes extracted FACTS with attribution, and facts carry no
    // licence to grant.
    //
    // The source relationship belongs in `sourceOrganization` (below) and in
    // the visible SourceLine, both of which say where the data came from
    // without claiming terms over it.
    sourceOrganization: [
      {
        "@type": "GovernmentOrganization",
        name: "Parliament of Australia",
        url: "https://www.aph.gov.au",
      },
    ],
    variableMeasured: [
      {
        "@type": "PropertyValue",
        name: "Members declaring an interest in a listed company",
      },
      {
        "@type": "PropertyValue",
        name: "Members declaring real estate in a suburb",
      },
      {
        "@type": "PropertyValue",
        name: "Register entries currently declared, by category",
      },
    ],
  };

  return (
    <>
      <JsonLd data={jsonLd} />
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={URL}
        dataSource="Registers of Members' and Senators' Interests, Parliament of Australia"
        dataFrequency="continuous during sitting periods"
        keywords={[
          "register of interests",
          "MP shareholdings",
          "declared interests",
        ]}
      />
      <DashboardLayout fullWidth>
        {/*
          `fullWidth` + a 100rem cap, not the default `container` + max-w-6xl.
          This is the densest surface on the site — a 7-column roll, a rail of
          aggregates, a heatmap — and the old double constraint (container's
          2rem padding inside the sidebar, then a 1152px inner cap) left ~380px
          of dead margin per side on a 1920 display while the table scrolled
          horizontally inside its own card. The wide cap keeps line lengths
          sane for prose via per-block max-w-prose/max-w-[70ch] instead of
          starving the data surfaces.
        */}
        <div className="mx-auto w-full max-w-[100rem] space-y-8">
          {/* A working header, not a hero: the reader landed on an analytics
              surface and the data should own the first screenful. The full
              editorial lede keeps every word — it is the load-bearing
              what-not-how-much claim — but at body size on one measure.

              From `2xl:` the KPI strip moves up BESIDE the masthead (title
              left, tiles as a 3x2 block right) — on a 1920+ display the
              stacked version left the whole right half of the first screenful
              empty. Same components, same copy, recomposed. */}
          <div className="space-y-8 2xl:grid 2xl:grid-cols-[minmax(0,1fr)_54rem] 2xl:items-center 2xl:gap-10 2xl:space-y-0">
            <header className="space-y-3">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-baseline gap-x-3">
                  <h1 className={pageTitle}>Parliament&rsquo;s Portfolio</h1>
                  <p className={`${eyebrow} translate-y-[-2px]`}>
                    Influence layer
                  </p>
                </div>
                <p className="max-w-[70ch] text-sm leading-relaxed text-muted-foreground">
                  What federal parliamentarians declare in the Registers of
                  Members&rsquo; and Senators&rsquo; Interests — the companies,
                  the suburbs, the gifts and sponsored travel, and how the
                  declarations change. The registers record{" "}
                  <strong>what</strong> is held; they do not record quantity or
                  value.
                </p>
              </div>
              <PoliticiansSectionNav active="overview" />
            </header>

            <section className="space-y-1.5">
              {/* ONE strip, not six cards: the container draws the border and
                the hairlines (gap-px over bg-border), each tile is a segment.
                Six separate cards with gutters read as six floating objects. */}
              <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-3 lg:grid-cols-6 2xl:grid-cols-3">
                {tiles.map((tile) => (
                  <CountTile
                    key={tile.label}
                    count={tile.count}
                    label={tile.label}
                    icon={tile.icon}
                    meta={tile.meta}
                    href={tile.href}
                    flush
                  />
                ))}
              </div>
              <FinePrint
                lead="Counts of register entries and of the things they name — never an amount."
                summary="About these counts"
              >
                <p>
                  A real-estate entry can list more than one address, so that
                  figure is a floor on what was declared, not a tally of
                  properties.
                </p>
                {/*
              THE TILE ROW SPANS TWO DIFFERENT LAYERS, AND THE SPLIT IS STATED
              RATHER THAN QUIETLY AVERAGED.

              The first tile counts the IDENTITY layer — everyone we hold a
              person for, both chambers, which is what the roll, the search
              index and the funding layer are all sized by. Every other tile
              counts the REGISTER. Those two numbers used to be the same and are
              not any more: senator identity was minted from the Parliamentary
              Handbook while the Senate's tabled register volumes remain
              unread, so a "parliamentarians" figure beside "entries currently
              declared" now implies register coverage for people whose register
              we have never opened.

              The alternative was to shrink the first tile back to the register's
              own population, which would have hidden the senators from the one
              place the hub states its size — so the tile keeps the honest
              denominator and this line carries the split.
            */}
                {senatorCount > 0 ? (
                  <p>
                    The first tile counts everyone we hold an identity for, in
                    both chambers;{" "}
                    <strong className="tabular-nums">{senatorCount}</strong> of
                    them are senators. The remaining tiles count the register.{" "}
                    {SENATE_REGISTER_GAP_CORPUS}
                  </p>
                ) : null}
              </FinePrint>
            </section>
          </div>

          <section className="space-y-3">
            {/*
              ONE ACCENT PER SECTION, from the `ui` group where the section is
              about the chamber rather than about a register category. The icon
              is decorative and the heading text is unchanged — rule 2 treats an
              icon beside a named person as copy, so an accent may only restate
              what the heading already says.
            */}
            <h2 className={sectionTitle}>
              <SectionIcon name="parliament" />
              Every parliamentarian, and what they declare
            </h2>
            {/*
              `min-w-0` ON BOTH GRID ITEMS, AND IT IS LOAD-BEARING. A grid item
              defaults to `min-width:auto`, which means "at least as wide as my
              content". The register table below sets a min-width (now
              `lg:min-w-[44rem]`) inside an `overflow-x-auto` wrapper, and that
              width propagated straight up through this item — so at 375 px the
              scroller never engaged and the WHOLE PAGE scrolled sideways
              instead, dragging the sticky header with it (measured +511 px of
              document overflow, with 4 of the 7 table columns and 2 of the 4
              filters off-screen). `minmax(0,1fr)` on the template fixes the
              same thing, but only where the two-column template applies — which
              is exactly where the bug did not matter. These two classes are
              what make the table scroll instead of the document.

              THE TWO-COLUMN SPLIT STARTS AT 1460px, NOT `lg:`. The rail is
              20rem and the seven-column table wants ~830px; below ~1460px of
              viewport (sidebar 256 + padding + rail + gap + 830) the pair
              cannot coexist without re-introducing the internal horizontal
              scrollbar the table just shed. Below the split the rail renders as
              a full-width three-module band under the table instead.
            */}
            <div className="grid gap-5 min-[1460px]:grid-cols-[minmax(0,1fr)_20rem]">
              {/*
                THE RAIL SETS THE ROW'S HEIGHT; THE TABLE FILLS TO IT — via
                ABSOLUTE FILL, not flex alone. A stretched flex child still
                feeds its content height into the grid row's auto sizing (the
                vertical twin of the `min-w-0` story above), so the row would
                size to the full loaded table and the rail could never cap it.
                From the split, this item goes `relative` and its content
                fills it absolutely: the item contributes ~nothing to row
                sizing, the ASIDE's natural height (donut + companies +
                industry, ~11 member rows' worth) becomes the row, and the
                card + SourceLine bottom lands exactly on the rail's bottom at
                every screen size. The island's root is the flex-1 filler and
                its scroller the basis-0 window.
              */}
              <div className="min-w-0 min-[1460px]:relative">
                <div className="space-y-3 min-[1460px]:absolute min-[1460px]:inset-0 min-[1460px]:flex min-[1460px]:flex-col min-[1460px]:gap-3 min-[1460px]:space-y-0">
                  <PoliticianRegisterTable
                    initialPage={table}
                    loadPage={loadPoliticianTable}
                    stateOptions={stateOptions}
                    partyOptions={partyOptions}
                  />
                  {/*
                  The citation sits with the data that names people, which is
                  what editorial-copy.test.ts's hub-section exclusion relies on:
                  the table island carries no SourceLine of its own because this
                  one covers it. The "About this data" band at the foot is the
                  dataset-level statement, not a substitute for this.
                */}
                  <SourceLine asAt={asAt} surface="politicians hub" />
                </div>
              </div>

              {/*
                THE RAIL HOLDS EXACTLY THREE MODULES, sized to the table beside
                it. It used to stack six — donut, companies, industry, an
                8-item filings feed and two cross-link cards — which made it
                ~2,040px tall against a ~920px table and left a screenful of
                empty column under the table. Filings moved to the status band
                below; the cross-link cards moved to "Where else this appears".
                Below the 1460px split the same three modules lay out as a
                side-by-side band (`md:grid-cols-3`) instead of a stack.
              */}
              <aside className="grid min-w-0 content-start gap-5 rounded-xl border bg-card p-3 md:grid-cols-3 min-[1460px]:grid-cols-1 min-[1460px]:gap-4 min-[1460px]:self-start">
                {donutSegments.length > 0 ? (
                  <CountDonut
                    segments={donutSegments}
                    centerLabel="entries"
                    title="What is declared, by category"
                  />
                ) : null}

                {/*
                  THE RAIL ECHOES THE SECTIONS BELOW, IT DOES NOT ADD A CLAIM.
                  These rows are the head of the "Most-declared ASX-listed
                  companies" table further down the page, so a reader who never
                  scrolls still sees the same names and the same figures.
                  Each one counts MEMBERS declaring an interest — never an
                  amount, and never a ranking of anything but people.
                */}
                <TopCompanies
                  stocks={(mostHeld?.stocks ?? []).slice(0, 7).map((s) => ({
                    stockCode: s.stockCode,
                    companyName: s.companyName,
                    politicianCount: s.politicianCount,
                  }))}
                />

                {industryTrends.length > 0 ? (
                  <div className="space-y-2">
                    <h3 className="text-sm font-medium">
                      <SectionIcon name="directorships" size="sm" />
                      Industry movement
                    </h3>
                    <ul className="space-y-1.5">
                      {industryTrends.slice(0, 8).map((trend) => (
                        <li key={trend.industry} className="space-y-0.5">
                          <div className="flex items-baseline justify-between gap-2 text-[11px]">
                            <span className="truncate">{trend.industry}</span>
                            <span className="shrink-0 tabular-nums text-muted-foreground">
                              {trend.currentCount} (
                              {signed(trend.currentCount - trend.count90dAgo)})
                            </span>
                          </div>
                          {/* CSS width, not a chart library: this is a count. */}
                          <div
                            className="h-2 rounded-sm bg-primary/70"
                            style={{
                              width: `${(trend.currentCount / maxIndustryCount) * 100}%`,
                            }}
                            aria-hidden
                          />
                        </li>
                      ))}
                    </ul>
                    <p className="text-[10px] leading-relaxed text-muted-foreground">
                      Distinct ASX-listed companies declared in each industry,
                      with the change against 90 days ago. Dated entries only.
                    </p>
                  </div>
                ) : null}
              </aside>
            </div>
          </section>

          {hasExplorer || (changes?.events?.length ?? 0) > 0 ? (
            <section className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-4">
              {(changes?.events?.length ?? 0) > 0 ? (
                <StatusCard title="Recent filings">
                  <ul className="space-y-1.5">
                    {(changes?.events ?? []).slice(0, 4).map((event, index) => (
                      <li
                        key={`${event.politician?.slug ?? "member"}-${index}`}
                      >
                        <div className="flex flex-wrap items-baseline gap-x-2 text-[10px] uppercase tracking-wide text-muted-foreground">
                          <span className="tabular-nums normal-case">
                            {shortDate(toDate(event.changedOn))}
                          </span>
                          {/*
                            THE TWO ICONS ARE THE SAME WEIGHT AND THE SAME
                            INK. A page sits into a folder or slides out of
                            one; neither is coloured, and neither is a tick or
                            a cross. A removal can mean an asset was disposed
                            of, a declaration was corrected, or the member left
                            parliament — the icon may not pick one, and it may
                            not read as the bad half of a good/bad pair.
                          */}
                          <span className="inline-flex items-center gap-1">
                            <PoliticsIcon
                              name={
                                event.kind === RegisterChangeKind.ADDED
                                  ? "entry-added"
                                  : "entry-removed"
                              }
                              size={12}
                            />
                            {event.kind === RegisterChangeKind.ADDED
                              ? "added"
                              : "removed"}
                          </span>
                        </div>
                        <div className="truncate text-[11px]">
                          {event.politician ? (
                            <>
                              {/* `py-1` on the INLINE link: padding on an inline
                                  box extends the pointer target without growing
                                  the line box, so the compact card keeps its
                                  density and the link keeps its hit area. */}
                              <Link
                                href={`/politicians/${event.politician.slug}`}
                                prefetch={false}
                                className="py-1 font-medium hover:underline"
                              >
                                {event.politician.displayName}
                              </Link>{" "}
                              ·{" "}
                            </>
                          ) : null}
                          <DeclaredEntity
                            declaredText={event.declaredText}
                            stockCode={event.stockCode}
                            companyName={event.companyName}
                            entityKind={event.entityKind}
                          />
                        </div>
                      </li>
                    ))}
                  </ul>
                  <Link
                    href="/politicians/changes"
                    className="inline-block text-[11px] text-muted-foreground underline decoration-dotted hover:text-foreground"
                  >
                    Every addition and removal →
                  </Link>
                </StatusCard>
              ) : null}

              {hasExplorer ? (
                <>
                  <StatusCard title="Coverage">
                    {extracted.length + partial.length + pending.length > 0 ? (
                      <CoverageNote
                        extracted={extracted}
                        partial={partial}
                        pending={pending}
                      />
                    ) : (
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        Register documents published by the Parliament of
                        Australia for parliaments{" "}
                        {overview?.firstParliament ?? explorer?.firstParliament}
                        –{overview?.lastParliament ?? explorer?.lastParliament}.
                      </p>
                    )}
                  </StatusCard>

                  <StatusCard title="Recent activity">
                    <p className="text-sm leading-relaxed">
                      <strong className="tabular-nums">
                        {explorer?.changes7d ?? 0}
                      </strong>{" "}
                      {plural(explorer?.changes7d ?? 0, "entry", "entries")}{" "}
                      entered or left the registers in the last 7 days, across{" "}
                      <strong className="tabular-nums">
                        {explorer?.membersChanged7d ?? 0}
                      </strong>{" "}
                      {plural(
                        explorer?.membersChanged7d ?? 0,
                        "member",
                        "members",
                      )}
                      .
                    </p>
                    <p className="text-[11px] leading-relaxed text-muted-foreground">
                      Over 30 days: {explorer?.changes30d ?? 0}{" "}
                      {plural(explorer?.changes30d ?? 0, "entry", "entries")}{" "}
                      across {explorer?.membersChanged30d ?? 0}{" "}
                      {plural(
                        explorer?.membersChanged30d ?? 0,
                        "member",
                        "members",
                      )}
                      . A change is an entry appearing in or leaving the
                      register — not a transaction.
                    </p>
                    <Link
                      href="/politicians/changes"
                      className="inline-block text-[11px] text-muted-foreground underline decoration-dotted hover:text-foreground"
                    >
                      Every addition and removal →
                    </Link>
                  </StatusCard>

                  <StatusCard title="Category movement">
                    {industryTrends.length > 0 ? (
                      <>
                        <ul className="space-y-1 text-sm">
                          {industryTrends.slice(0, 3).map((trend) => (
                            <li
                              key={trend.industry}
                              className="flex items-baseline justify-between gap-2"
                            >
                              <span className="truncate">{trend.industry}</span>
                              <span className="shrink-0 tabular-nums text-[11px] text-muted-foreground">
                                {trend.count90dAgo} → {trend.currentCount} (
                                {signed(trend.currentCount - trend.count90dAgo)}
                                )
                              </span>
                            </li>
                          ))}
                        </ul>
                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                          Distinct ASX-listed companies declared in each
                          industry, now and 90 days ago. Dated entries only: an
                          entry whose start date the register does not state is
                          excluded from both sides.
                        </p>
                      </>
                    ) : (
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        No dated movement to compare over the last 90 days.
                      </p>
                    )}
                  </StatusCard>
                </>
              ) : null}
            </section>
          ) : null}

          {/*
            TWO BAR LISTS, SIDE BY SIDE FROM `xl:`. Both count people — members
            declaring a company, members declaring by state — so pairing them
            juxtaposes like with like, and together they fill the width one of
            them used to leave empty. Below `xl:` they stack as before.
          */}
          <div className="grid gap-8 xl:grid-cols-[minmax(0,5fr)_minmax(0,4fr)] xl:items-start xl:gap-10">
            <section id="most-declared" className="scroll-mt-24 space-y-3">
              <h2 className={sectionTitle}>
                <SectionIcon name="shareholdings" />
                Most-declared ASX-listed companies
              </h2>
              <p className="text-sm text-muted-foreground">
                Counted by{" "}
                <strong>number of members declaring an interest</strong> — not
                by any amount. The bars compare people, nothing more.
              </p>
              {/*
                THE WHOLE RANKED HEAD, IN A FIXED WINDOW. The list used to stop
                at 12 rows rendered flat; it now carries every company the rpc
                can return (its 200-row ceiling) inside the same fixed-height
                scroller pattern the register table uses — the top ~10 are the
                initial view, a partly-cut row signals the scroll, and the
                section's height (and the page's) no longer depends on how many
                companies parliament declares. All rows are server-rendered
                into the ISR HTML; nothing loads on scroll, it is simply there.
                Plain <a>s, not next/link: 200 bulk links would otherwise
                re-create the roll's measured prefetch storm, and each Link is
                a client component to hydrate.
              */}
              {/* 33rem ≈ ten 53px rows with the tenth partly cut — the cut row
                  is the scroll affordance. */}
              <div className="max-h-[33rem] overflow-auto overscroll-contain rounded-lg border bg-background px-3">
                <table className={MOST_DECLARED_TABLE}>
                  <caption className="sr-only">
                    Number of federal parliamentarians declaring an interest in
                    each ASX-listed company. A count of declarations, not an
                    amount invested.
                  </caption>
                  <thead className="sr-only">
                    <tr>
                      <th>Company</th>
                      <th>Members declaring</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(mostHeld?.stocks ?? []).map((s) => (
                      <tr key={s.stockCode}>
                        <th scope="row">
                          <a href={`/shorts/${s.stockCode}`}>{s.stockCode}</a>
                          <span>{s.companyName}</span>
                        </th>
                        <td>
                          <div>
                            <span
                              style={{
                                width: `${Math.round((s.politicianCount / maxCount) * 1000) / 10}%`,
                              }}
                            />
                            {s.politicianCount}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {/* The count line states the window honestly: the rpc's 200-row
                  ceiling is below the corpus total, and a scroller that ends
                  must not read as the end of the register. */}
              <p className="text-[11px] tabular-nums text-muted-foreground">
                {mostHeldCount < declaredCompanyTotal
                  ? `Showing the ${mostHeldCount} most-declared of ${declaredCompanyTotal} companies declared in the registers.`
                  : `Showing all ${mostHeldCount} companies declared in the registers.`}
              </p>
            </section>

            {(analytics?.states.length ?? 0) > 0 ? (
              <section className="space-y-3">
                <h2 className={sectionTitle}>
                  <SectionIcon name="electorate" />
                  Members declaring company interests, by state
                </h2>
                {/* "the members who declare" would read across both chambers.
                  Every row here comes from the House registers, so the sentence
                  names the corpus it is counted over rather than leaving a
                  reader to assume senators are in it. */}
                <p className="text-sm text-muted-foreground">
                  Where the members whose registers we have read sit, among
                  those declaring a company interest — a count of people, and a
                  function of how many seats a state has as much as anything
                  else. Senators are not in this count: their registers have not
                  been read into this site.
                </p>
                <table className="w-full max-w-xl text-sm xl:max-w-none">
                  <caption className="sr-only">
                    Number of federal parliamentarians from each state or
                    territory declaring an interest in an ASX-listed company.
                  </caption>
                  <thead className="sr-only">
                    <tr>
                      <th>State</th>
                      <th>Members declaring</th>
                      <th>Distinct companies</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(analytics?.states ?? []).map((s) => (
                      <tr key={s.stateCode} className="border-b last:border-0">
                        <th
                          scope="row"
                          className="w-16 py-1.5 text-left font-normal"
                        >
                          {s.stateCode}
                        </th>
                        <td className="py-1.5">
                          <div className="flex items-center gap-2">
                            <div
                              className="h-3 rounded-sm bg-primary/70"
                              style={{
                                width: `${(s.people / maxStatePeople) * 100}%`,
                              }}
                              aria-hidden
                            />
                            <span className="shrink-0 tabular-nums text-xs text-muted-foreground">
                              {s.people}
                            </span>
                          </div>
                        </td>
                        <td className="w-32 py-1.5 text-right text-[11px] text-muted-foreground">
                          {s.companies} companies
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ) : null}
          </div>

          <section className="space-y-3">
            <h2 className={sectionTitle}>
              <SectionIcon name="directorships" />
              Which parties declare interests in which industries
            </h2>
            {/* A party's row is a count over the registers WE HAVE READ. Both
                chambers contribute now, but the older, scanned Senate volumes
                are still unread — unsaid, a short row reads as a party that
                declares little, when for a Senate-heavy party part of it can
                still be volumes we have not opened. */}
            <p className="max-w-prose text-sm text-muted-foreground">
              Each cell counts <strong>members</strong>, not holdings and not
              money — a member who declares four banks is one member.
            </p>
            <FinePrint lead="" summary="How these cells are counted">
              <p>
                The registers record no quantity or value, so nothing here can
                be weighted by size. Every cell is counted over the registers we
                have read — both chambers, though older, scanned Senate volumes
                are not read yet — so a small row can be our coverage rather
                than that party&rsquo;s declarations.
              </p>
            </FinePrint>
            <RegisterHeatmap {...registerHeatmapProps(analytics)} />
          </section>

          <section className="space-y-3">
            <h2 className={sectionTitle}>
              <SectionIcon name="coverage" />
              Every parliamentarian
            </h2>
            {/*
              The complete roll, server-rendered. The table above pages 25 at a
              time and the explorer is a client island, so neither puts every
              profile URL in the HTML; this does. <details> keeps them in the DOM
              while collapsed — the same trick the profile page uses for suburbs.
            */}
            {/* THE COVERAGE CONTEXT HAS TO BE REACHABLE FROM THE ROLL ITSELF.
                Every senator's card below shows "0 listed / 0 property", which
                is the data — but a column of zeroes with nothing beside it is
                read as a finding about 171 named people. */}
            {senatorCount > 0 ? (
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {SENATE_REGISTER_GAP_CORPUS}
              </p>
            ) : null}
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">
                {people?.total ?? 0} members and senators
              </summary>
              <PartyTileStyles />
              {/*
                Plain <a>s, never next/link. A Link is a client component to
                hydrate per member, and a prefetching one was the single
                biggest source of the hub's load-time request storm: 400
                member links were 400 candidate RSC prefetches (~23 KB each),
                and the measured first load pulled 1,179 KB across 56 requests
                before the reader had clicked anything. A roll is a directory,
                not a set of likely next steps.
              */}
              <ul className={ROLL_LIST}>
                {roll.map((p) => {
                  const where = [
                    p.partyAb ? partyLabel(p.partyAb) : "",
                    p.division,
                    p.stateCode,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <li key={p.slug}>
                      <a href={`/politicians/${p.slug}`}>{p.displayName}</a>
                      {where ? (
                        <p>
                          {p.partyAb ? (
                            <span className={partyTileClass(p.partyAb)} aria-hidden>
                              {partyMonogram(p.partyAb)}
                            </span>
                          ) : null}
                          {where}
                        </p>
                      ) : null}
                      <p>{`${p.declaredListedCount} listed · ${p.declaredPropertyCount} property`}</p>
                    </li>
                  );
                })}
              </ul>
            </details>
          </section>

          <section className="space-y-3">
            <h2 className={sectionTitle}>Where else this appears</h2>
            {/*
              The funding and comparison cards used to sit in the table's rail,
              where their height helped push a screenful of empty column under
              the table. They are wayfinding, and this is the wayfinding
              section — the two plain links keep the same words they always
              had, boxed to match.
            */}
            <div className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-5">
              <div className="space-y-2 rounded-lg border bg-card p-4">
                <h3 className="text-sm font-medium">
                  <SectionIcon name="gifts" size="sm" />
                  Gifts &amp; sponsored travel
                </h3>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Search verbatim Item 11 (Gifts) and Item 12 (Sponsored travel
                  or hospitality) declarations across parliament, with topic
                  filters, holder breakdown, and direct APH PDF links.
                </p>
                <Link
                  href="/politicians/gifts"
                  className="inline-block text-[11px] underline decoration-dotted hover:text-foreground"
                >
                  Open the gifts registry →
                </Link>
              </div>
              {/*
                THE ONE CROSS-LINK TO THE FUNDING LAYER, and its copy does the
                work of keeping the two apart. The register above records what
                a member holds and never how much; the AEC Transparency
                Register records what PARTIES declared receiving, and money
                given to a party is not money given to a member. The card says
                so rather than leaving a reader to assume the link continues
                the same subject.
              */}
              <div className="space-y-2 rounded-lg border bg-card p-4">
                <h3 className="text-sm font-medium">
                  <SectionIcon name="donation-receipt" size="sm" />
                  Party funding and donations
                </h3>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  A separate source: what registered parties declared receiving
                  each financial year, who the payers were, and which of them
                  are ASX-listed companies, as lodged with the AEC. Party money
                  is not attributable to any individual member.
                </p>
                <Link
                  href="/politicians/donations"
                  className="inline-block text-[11px] underline decoration-dotted hover:text-foreground"
                >
                  Open the funding explorer →
                </Link>
              </div>

              <div className="space-y-2 rounded-lg border bg-card p-4">
                <h3 className="text-sm font-medium">
                  <SectionIcon name="compare" size="sm" />
                  Compare two members
                </h3>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Put two members side by side: what each declares, what both
                  declare, and where they differ. Counts only, symmetrically —
                  no score and no ranking between them.
                </p>
                <Link
                  href="/politicians/compare"
                  className="inline-block text-[11px] underline decoration-dotted hover:text-foreground"
                >
                  Open the comparison →
                </Link>
              </div>

              <div className="flex items-center rounded-lg border bg-card p-4 text-sm">
                <Link
                  href="/politicians/short-interest"
                  className="hover:underline"
                >
                  Declared interests in companies carrying short interest →
                </Link>
              </div>

              <div className="flex items-center rounded-lg border bg-card p-4 text-sm">
                <Link href="/politicians/changes" className="hover:underline">
                  Recent register additions and removals →
                </Link>
              </div>
            </div>
          </section>

          <div className="space-y-6">
            <AboutThisData
              sourceHref={REGISTER_SOURCE_URL}
              licence={licence}
              asAt={asAtIso}
              updateCadence="Re-extracted as new register documents are published — continuously during sitting periods."
              methodologyHref="#method-and-caveats"
              reportErrorHref={REPORT_ERROR_HREF}
            />
            <div id="method-and-caveats" className="scroll-mt-24">
              <CaveatNote />
            </div>
          </div>
        </div>
      </DashboardLayout>
    </>
  );
}
