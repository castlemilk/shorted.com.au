import "~/styles/uplift/ideas.css";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getStrategies } from "~/app/actions/getStrategies";
import { getStrategyPicks } from "~/app/actions/getStrategyPicks";
import { getStrategyEvidence } from "~/app/actions/strategies/getStrategyEvidence";
import { metadata as current } from "~/app/strategies/page";
import { PicksProvenance } from "~/@/components/picks/picks-provenance";
import { RuleLegend, StatusLamp } from "~/@/components/picks/picks-table";
import { StatusChain } from "~/@/components/picks/status-chain";
import {
  BreadcrumbListSchema,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { ExplorerIsland } from "~/@/components/strategies/explorer-island";
import { MarketRegime, OwnStrategy, StrategyTiles } from "~/@/components/uplift/ideas/strategies";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink, Callout, Section, TextLink } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { buildStrategyHub } from "~/@/lib/strategies/hub";
import { STRATEGIES, STRATEGY_SLUGS } from "~/@/lib/strategies/registry";
import { STATUS_DESCRIPTIONS, STATUS_LABELS } from "~/@/lib/strategies/shortlist";
import { PICK_STATUSES } from "~/@/lib/strategies/types";
import { withShareImage } from "~/@/lib/uplift/share-image";
import { strategyTiles } from "~/@/lib/uplift/strategies";

/** `/strategies` in the uplift: the stock picker's front page. The current one is app/strategies/page.tsx. */

export const metadata = withShareImage(current, { alt: "ASX Stock Picker" });

// As app/strategies/page.tsx: static, from reads that are each cached for an hour.
export const revalidate = 21600;

const URL = `${siteConfig.url}/strategies`;

export default async function StrategiesPage() {
  const [list, evidence, ...picks] = await Promise.all([
    getStrategies(),
    getStrategyEvidence(),
    ...STRATEGY_SLUGS.map((slug) => getStrategyPicks(slug)),
  ]);
  // A failed read shortens this render's life, so a recovered API shows within a minute.
  if (!list || !evidence || picks.some((result) => result === null)) await bailOnEmptyRender();

  const { cards, provenanceSource, explorer } = buildStrategyHub({ list, evidence, picks });
  const { own, others } = strategyTiles(cards, [
    ...(list?.strategies ?? []),
    ...picks.map((result) => result?.strategy),
  ]);

  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Strategies", url: URL },
        ]}
      />
      <ItemListStructuredData
        name="ASX Stock Picker strategies"
        description={current.description ?? ""}
        itemType="WebPage"
        items={cards.map(({ slug }) => ({
          name: STRATEGIES[slug]!.h1,
          url: `${URL}/${slug}`,
          description: STRATEGIES[slug]!.description,
        }))}
      />

      <PageHead
        kicker="Strategies"
        title="Strategies you can follow"
        lead="Each one is a set of rules run against every ASX stock after the close. Understand the approach, inspect the evidence, then follow its signals."
        art="strategies"
        actions={
          <>
            <ButtonLink href="/strategies/compare" icon="compare">
              Compare
            </ButtonLink>
            <ButtonLink href="/strategies/my" icon="star">
              My strategies
            </ButtonLink>
          </>
        }
      />

      <MarketRegime regime={list?.regime ?? null} />

      {own && <OwnStrategy tile={own} />}

      <Section
        id="more-strategies"
        title="More strategies"
        sub="Classic rule sets, run the same way every night. Every rule is shown for every stock as pass, fail or unknown, so you can see exactly why a name made the list and what it is still missing."
      >
        <StrategyTiles tiles={others} />
        {!list && picks.every((result) => result === null) && (
          <p className="sh-muted">
            Live picks are temporarily unavailable. They refresh automatically.
          </p>
        )}
        <div className="sh-kept">
          <PicksProvenance
            asOf={provenanceSource?.asOf ?? ""}
            coverage={provenanceSource?.fundamentalsCoverageCount ?? 0}
            rowsCount={provenanceSource?.fundamentalsRowsCount ?? 0}
            universe={provenanceSource?.universeCount ?? 0}
          />
        </div>
      </Section>

      <Section
        id="evidence"
        title="How each one has done"
        sub="Filter the strategies, choose a window, and pick two or three to compare."
      >
        <div className="sh-kept sh-explorer">
          <ExplorerIsland model={explorer} header={null} />
        </div>
      </Section>

      <Section id="how-heading" title="How the picks work">
        <div className="sh-prose">
          <p>
            Each strategy is a fixed set of rules taken from its author and tested every trading day
            against daily prices, the S&amp;P/ASX 200, reported company fundamentals and ASIC short
            positions. A rule is unknown when the data is missing, or when the figure is not
            meaningful for the company (a bank&apos;s cash conversion, say), and unknown never counts
            as a pass.
          </p>
          <p>
            Stocks are ranked by status first, then by a 0 to 100 score: a rule earns more of its
            weight the more decisively it passes, and a setup earns part of its trigger rule&apos;s
            weight for how close its measure is to the trigger, so the names nearest to firing rank
            first.
          </p>
        </div>
        <dl className="sh-kept sh-statuskey">
          {PICK_STATUSES.map((status) => (
            <div key={status}>
              <dt>
                <StatusLamp status={status} />
                {STATUS_LABELS[status]}
                <StatusChain status={status} />
              </dt>
              <dd>{STATUS_DESCRIPTIONS[status]}</dd>
            </div>
          ))}
          <div>
            <dt>Rule marks</dt>
            <dd>
              <RuleLegend rules={[]} />
            </dd>
          </div>
        </dl>
      </Section>

      <Callout kicker="Backtester" title="Test your own short-interest rule">
        <p>
          Backtest custom short-interest thresholds, 20-day surges and short-covering triggers on any
          ASX stock against historical closes, with ASIC&apos;s four-day lag, transaction costs and
          downloadable trade ledgers.
        </p>
        <p className="sh-actions">
          <ButtonLink href="/strategies/short-backtest" variant="primary" iconRight="arrow-right">
            Open backtester
          </ButtonLink>
          <ButtonLink href="/pulse/divergence">Divergence signals</ButtonLink>
        </p>
      </Callout>

      <p className="sh-fineprint">
        Not financial advice: these are mechanical readings of published rules, not recommendations.
        See also <TextLink href="/scans">short interest scans</TextLink>,{" "}
        <TextLink href="/screener">the screener</TextLink> and{" "}
        <TextLink href="/battlegrounds">short squeeze candidates</TextLink>.
      </p>
    </main>
  );
}
