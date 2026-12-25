import "~/styles/uplift/places.css";
import { Suspense } from "react";
import { DESCRIPTION, TITLE, URL, loadPriceDrops } from "~/app/price-drops/load-price-drops";
import { metadata as current } from "~/app/price-drops/page";
import { AddressDropsBoard } from "~/@/components/housing/address-drops-board-loader";
import { StateDropsMap } from "~/@/components/housing/price-drops/state-drops-map-loader";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { NearScreen } from "~/@/components/uplift/places/lazy";
import { PageNote, Sources, StaleNotice } from "~/@/components/uplift/places/parts";
import {
  AgencyCuts,
  Capitulation,
  DiscountIndex,
  NationalFigures,
  StateCuts,
  SuburbCuts,
} from "~/@/components/uplift/places/price-drops";
import { ButtonLink, Section } from "~/@/components/uplift/primitives";
import { fmtDropsDate } from "~/@/lib/housing/drops-freshness";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/price-drops` in the uplift. The current one is app/price-drops/page.tsx. */

export const metadata = withShareImage(current, {
  alt: "Historical Australian house price drops",
});

export const revalidate = 21600;
export const maxDuration = 60;

export default async function PriceDropsPage() {
  const {
    national,
    states,
    suburbRows,
    agencies,
    addresses,
    dropIndex,
    indexDataThroughIso,
    freshness,
    catalogSuburbs,
    emptyState,
    jsonLd,
  } = await loadPriceDrops();
  const catalog =
    catalogSuburbs > 0 ? `a ${catalogSuburbs.toLocaleString("en-AU")}-suburb catalog` : null;

  return (
    <main id="content" className="sh-page sh-page--flat">
      {emptyState === "loading" && <span hidden data-isr-shell="empty" />}
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={URL}
        dataSource="realestate.com.au, domain.com.au"
        keywords={[
          "house price drops Australia",
          "price cuts by suburb",
          "real estate price reductions",
        ]}
      />
      <JsonLd data={jsonLd} />

      <PageHead
        crumbs={[{ label: "Housing", href: "/housing" }, { label: "Price drops" }]}
        kicker="Housing"
        title="Historical asking-price cuts"
        lead={
          <>
            The archive covers for-sale listings across {catalog ?? "a catalog of suburbs"} in NSW,
            Victoria, Queensland, South Australia and Western Australia, with asking-price cuts
            grouped by state, suburb, address and agency. The figures exclude cuts beyond 40% as
            listing corrections and count each address once, even if it appeared on both portals.
          </>
        }
        actions={
          <ButtonLink href="/housing" icon="housing">
            House prices tracker
          </ButtonLink>
        }
      />

      <div className="sh-pl-status">
        <p>
          <b>New listing collection is paused. This page shows historical figures.</b>
        </p>
        {freshness.dataToLabel && (
          <p data-testid="price-drops-data-to">
            <b>{freshness.dataToLabel}</b>
            {freshness.asOfIso && (
              <>, figures refreshed {fmtDropsDate(new Date(freshness.asOfIso))}</>
            )}
          </p>
        )}
      </div>
      <StaleNotice freshness={freshness} scope="on this page" testId="price-drops-stale" />

      {emptyState ? (
        <PageNote testId="price-drops-empty" state={emptyState}>
          {emptyState === "withheld"
            ? "Price-drop figures are not available at the moment."
            : emptyState === "dated"
              ? `No listing has been seen since ${(freshness.dataToLabel ?? "").replace(/^Data to /, "")}. The rankings require a listing observation within 14 days, so no listings qualify for this view.`
              : "Price-drop data is loading. Check back shortly."}
        </PageNote>
      ) : (
        <>
          {dropIndex.points.length > 0 && (
            <DiscountIndex
              points={dropIndex.points}
              trackingSince={dropIndex.trackingSince}
              dataThroughIso={indexDataThroughIso}
            />
          )}
          {national && <NationalFigures national={national} />}

          <Section
            id="state-drops"
            title="Drops by state"
            sub="Share of tracked listings that cut their asking price in the 30-day period ending on the data date, counting only listings observed in the 14-day window. A state qualifies when at least 60% of its tracked suburbs were observed in that window. Select a state on the map to filter the address board, or use the table for asking and sold figures and suburb details."
          >
            <div className="sh-card sh-pl-map sh-kept">
              {/* The map reads the address's `?state=`, which suspends on a static page. */}
              <Suspense fallback={<div className="sh-pl-wait" />}>
                <NearScreen>
                  <StateDropsMap states={states} />
                </NearScreen>
              </Suspense>
            </div>
            <StateCuts states={states} />
          </Section>

          <Section
            id="suburb-cuts"
            title="Suburbs cutting hardest"
            sub="Suburbs ranked by the number of listings with an asking-price cut in the 30-day period ending on the data date. A suburb needs at least three such listings to appear."
            action={{ href: "/housing", label: "Every tracked suburb on the housing dashboard" }}
          >
            <SuburbCuts suburbs={suburbRows} />
          </Section>

          {dropIndex.points.length > 0 && (
            <Capitulation points={dropIndex.points} dataThroughIso={indexDataThroughIso} />
          )}

          <Section
            id="address-drops"
            title="Biggest individual drops"
            sub="Physical addresses ranked by recorded asking-price cuts against the earliest comparable ask for the same listing. The calculation compares like-for-like prices and excludes concurrent asks from the other portal. The figures count each address once across portals and relists, with the marketing agency where captured. Each row opens the per-address price history."
          >
            <div className="sh-kept">
              <Suspense fallback={<div className="sh-pl-wait" />}>
                <AddressDropsBoard initialAddresses={addresses} embedded />
              </Suspense>
            </div>
          </Section>

          {agencies.length > 0 && (
            <Section
              id="agency-drops"
              title="Agencies cutting hardest"
              sub="Real-estate agencies ranked by asking-price cuts in the 30-day period ending on the data date. An agency needs at least three tracked active listings in that period to appear. Agencies come from realestate.com.au listings only. Domain listings carry no agency, so their cuts are excluded from agency rankings."
            >
              <AgencyCuts agencies={agencies} />
            </Section>
          )}
        </>
      )}

      <Sources>
        <b>Method and caveats.</b> Derived from for-sale listings on realestate.com.au and Domain
        across {catalog ?? "a catalog"} in NSW, VIC, QLD, SA and WA, centred on the capital cities
        and their fringes: state rollups reflect those suburbs, not whole-state markets. A listing
        counted as on the market only if recorded in the 14-day observation window. The 30-day
        windows end on the data date shown at the top of the page. Auction and price-on-application
        listings carry no numeric ask and are excluded from price aggregates. *Sold figures are
        incidental captures of sold-tagged cards (the last displayed price, not a verified
        settlement price): treat them as indicative. Individual listings are not republished;
        address rows link to our per-address history, which links to the source portal. Not
        financial advice.
      </Sources>
    </main>
  );
}
