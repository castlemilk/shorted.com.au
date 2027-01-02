import "~/styles/uplift/markets.css";
import { loadPulse } from "~/app/pulse/load-pulse";
import { metadata as current } from "~/app/pulse/page";
import { PulseCommunityStrip } from "~/app/pulse/pulse-community-strip";
import { pulseView } from "~/app/pulse/pulse-view";
import { ShortFlowNarrative } from "~/app/short-flow-narrative";
import { DigestSubscribeStrip } from "~/@/components/pulse/digest-subscribe-strip";
import {
  BreadcrumbListSchema,
  DatasetStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { fixed } from "~/@/components/uplift/format";
import { AlertLink } from "~/@/components/uplift/markets/alert-link";
import {
  CrowdedTable,
  MoverTable,
  PulseIndustries,
  rises,
} from "~/@/components/uplift/markets/pulse-tables";
import { PageHead } from "~/@/components/uplift/page/page-head";
import {
  ButtonLink,
  Delta,
  Icon,
  RowList,
  Section,
  TextLink,
} from "~/@/components/uplift/primitives";
import { StockLogo } from "~/@/components/uplift/stock-logo";
import { siteConfig } from "~/@/config/site";
import { asicDate } from "~/@/lib/uplift/asic-date";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/pulse` in the uplift: who is adding to their shorts and who is leaving. */

export const metadata = withShareImage(current, {
  alt: "ASX Market Pulse — Unusual Short Flow & Crowded Trades",
});

// As app/pulse/page.tsx.
export const revalidate = 1800;

const URL = `${siteConfig.url}/pulse`;
const ABOUT =
  "Daily snapshot of ASX short-interest builders, short covering, crowded squeeze trades, and sector concentration from official ASIC data.";

export default async function PulsePage() {
  const input = await loadPulse();
  const updated = asicDate(input.topData?.lastUpdated) ?? undefined;
  const {
    asOf: reported,
    gainers,
    losers,
    volatile,
    communityCandidates,
    topIndustries,
    notableMoves,
    hasAnyLiveData,
  } = pulseView(input);
  const asOf = updated ? reported : null;

  return (
    <main id="content" className="sh-page sh-page--flat sh-markets">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Market Pulse", url: URL },
        ]}
      />
      <DatasetStructuredData
        datasetInfo={{
          name: "ASX Market Pulse — Unusual Short Flow & Crowded Trades",
          description: ABOUT,
          url: URL,
          dateModified: updated,
        }}
      />
      <LLMMeta
        title="ASX Market Pulse — Unusual Short Interest & Crowded Trades"
        description={ABOUT}
        url={URL}
        keywords={["ASX market pulse", "short covering ASX", "crowded short trades"]}
        dataSource="ASIC"
        dataFrequency="daily"
        lastUpdated={updated}
      />
      <PageHead
        kicker="Market pulse"
        title="Who is adding, who is leaving"
        lead={`Unusual moves in ASX short interest, crowded trades, the most shorted industries and what moved the market. From ASIC’s daily short position reports${asOf ? `, as of ${asOf}` : ""}, published four trading days later.`}
        actions={
          <>
            <ButtonLink href="/pulse/divergence" icon="holders">
              Divergence
            </ButtonLink>
            <ButtonLink href="/alerts" icon="alert">
              Set alerts
            </ButtonLink>
          </>
        }
      />
      <nav className="sh-mk-links" aria-label="Pulse tools">
        <TextLink href="/calculators?tab=portfolio">
          <Icon name="shield" size={16} />
          Portfolio risk
        </TextLink>
        <TextLink href="/calculators">
          <Icon name="calculator" size={16} />
          Calculators
        </TextLink>
        <TextLink href="/templates">
          <Icon name="grid" size={16} />
          Templates
        </TextLink>
        <a className="sh-lnk" href="/pulse/rss.xml" title="Subscribe to Market Pulse RSS feed">
          <Icon name="rss" size={16} />
          RSS
        </a>
      </nav>

      {!hasAnyLiveData && (
        <p>
          The pulse is temporarily unavailable. See the{" "}
          <TextLink href="/top">top 100 most shorted ASX stocks</TextLink> or the{" "}
          <TextLink href="/battlegrounds">squeeze battlegrounds</TextLink> directly.
        </p>
      )}

      {(gainers.length > 0 || losers.length > 0) && (
        <div className="sh-cols">
          {gainers.length > 0 && (
            <Section
              id="pulse-building"
              title="Shorts rose most"
              sub="The largest rises over three months among the 100 most shorted, in percentage points."
              action={{ href: "/top", label: "Top 100" }}
            >
              <MoverTable
                movers={gainers}
                column="3 months"
                figure={({ change }) => <Delta value={change} />}
                alert="rises"
              />
            </Section>
          )}
          {losers.length > 0 && (
            <Section
              id="pulse-covering"
              title="Shorts fell most"
              sub="The largest falls over the same three months, as short sellers buy back."
            >
              <MoverTable
                movers={losers}
                column="3 months"
                figure={({ change }) => <Delta value={change} />}
                alert="above"
              />
            </Section>
          )}
        </div>
      )}

      {(input.battlegrounds.length > 0 || topIndustries.length > 0) && (
        <div className="sh-cols">
          {input.battlegrounds.length > 0 && (
            <Section
              id="pulse-crowded"
              title="Crowded trades"
              sub="High short interest that would take days of trading to buy back. Watched for a squeeze."
              action={{ href: "/battlegrounds", label: "Battlegrounds" }}
            >
              <CrowdedTable rows={input.battlegrounds} />
            </Section>
          )}
          {topIndustries.length > 0 && (
            <Section
              id="pulse-industries"
              title="Most shorted industries"
              sub="By the average of every tracked stock in the industry, at most its 50 most shorted."
              action={{ href: "/themes", label: "Themes" }}
            >
              <PulseIndustries industries={topIndustries} />
            </Section>
          )}
        </div>
      )}

      {volatile.length > 0 && (
        <Section
          id="pulse-volatile"
          title="Widest swings"
          sub="Among the 100 most shorted. The range is the three months’ high less their low."
        >
          <MoverTable
            movers={volatile}
            column="Range"
            figure={({ volatility }) => `${fixed(volatility, 2)} pp`}
            alert="rises"
          />
        </Section>
      )}

      {notableMoves.length > 0 && (
        <Section
          id="pulse-moves"
          title="Recent market moves"
          action={{ href: "/market-moves", label: "All market moves" }}
        >
          <RowList
            label="Recent market moves"
            rows={notableMoves.map((move) => ({
              key: move.moveKey,
              title: move.headline,
              href: `/market-moves#move-${move.moveKey}`,
              lead: move.stockCode ? <StockLogo code={move.stockCode} size={28} /> : undefined,
              meta: (
                <>
                  {move.stockCode ? (
                    <TextLink href={`/shorts/${move.stockCode}`}>{move.stockCode}</TextLink>
                  ) : (
                    MOVE_KIND[move.kind]
                  )}
                  {move.companyName && ` · ${move.companyName}`}
                  {move.summary && <span className="sh-mk-under">{move.summary}</span>}
                </>
              ),
              trail: (
                <>
                  {typeof move.changePct === "number" && (
                    <Delta value={move.changePct} unit="%" decimals={1} of="price" />
                  )}
                  {move.stockCode && (
                    <AlertLink href={rises(move.stockCode)} label={`Set alert for ${move.stockCode}`} />
                  )}
                </>
              ),
            }))}
          />
        </Section>
      )}

      <div className="sh-kept">
        <ShortFlowNarrative />
      </div>

      {hasAnyLiveData && communityCandidates.length > 0 && (
        <div className="sh-kept">
          <PulseCommunityStrip candidates={communityCandidates} />
        </div>
      )}
      <div className="sh-kept">
        <DigestSubscribeStrip context="pulse" />
      </div>
    </main>
  );
}

const MOVE_KIND = { stock: "Stock", index: "Index", sector: "Sector", market: "Market" } as const;
