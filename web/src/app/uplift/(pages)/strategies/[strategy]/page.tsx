import { notFound } from "next/navigation";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getStrategyPicks } from "~/app/actions/getStrategyPicks";
import { getStrategyEvidence } from "~/app/actions/strategies/getStrategyEvidence";
import { generateMetadata as current } from "~/app/strategies/[strategy]/page";
import { PicksSortedView } from "~/app/strategies/[strategy]/picks-sorted-view";
import { PicksProvenance } from "~/@/components/picks/picks-provenance";
import { RuleLegend } from "~/@/components/picks/picks-table";
import { StrategyPanel } from "~/@/components/picks/strategy-panel";
import { StrategySwitcher } from "~/@/components/picks/strategy-switcher";
import {
  BreadcrumbListSchema,
  DatasetStructuredData,
  ItemListStructuredData,
} from "~/@/components/seo/enhanced-structured-data";
import { EvidenceCard } from "~/@/components/strategies/evidence-card";
import { VersionChip } from "~/@/components/strategies/version-chip";
import { Related } from "~/@/components/uplift/ideas/related";
import { MarketRegime } from "~/@/components/uplift/ideas/strategies";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { Section } from "~/@/components/uplift/primitives";
import { siteConfig } from "~/@/config/site";
import { strategyProfile } from "~/@/lib/strategies/profile";
import { STRATEGIES, getStrategy } from "~/@/lib/strategies/registry";
import { formatStatusCount } from "~/@/lib/strategies/shortlist";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** A strategy's Overview in the uplift. The current one is app/strategies/[strategy]/page.tsx. */

interface PageProps {
  params: Promise<{ strategy: string }>;
}

export async function generateMetadata(props: PageProps) {
  return withShareImage(await current(props), { alt: "ASX stock picker strategy on Shorted.com.au" });
}

// As app/strategies/[strategy]/page.tsx.
export const revalidate = 21600;
export const maxDuration = 60;

export default async function StrategyPage({ params }: PageProps) {
  const { strategy: slug } = await params;
  const seo = getStrategy(slug);
  if (!seo) notFound();

  const [data, evidenceList] = await Promise.all([getStrategyPicks(seo.slug), getStrategyEvidence()]);
  // Either read failing shortens this render's life, so a recovered API shows within a minute.
  if (!data || !evidenceList) await bailOnEmptyRender();
  const { strategy, strategyName, evidence, rules, filterProps, listed } = strategyProfile(
    seo,
    data,
    evidenceList,
  );
  const url = `${siteConfig.url}/strategies/${seo.slug}`;
  const version = data?.version ?? strategy?.version ?? null;
  const core = rules.filter((rule) => rule.core).length;
  const hold = strategy?.metadata?.holdingPeriod;

  return (
    <div className="sh-profile-body">
      <BreadcrumbListSchema
        items={[
          { name: "Home", url: siteConfig.url },
          { name: "Strategies", url: `${siteConfig.url}/strategies` },
          { name: seo.h1, url },
        ]}
      />
      <DatasetStructuredData
        datasetInfo={{
          name: `${seo.h1}: ASX stock picks`,
          description: seo.description,
          url,
          dateModified: data && data.asOf.length > 0 ? data.asOf : undefined,
        }}
      />
      {listed.length > 0 && (
        <ItemListStructuredData
          name={`${seo.h1}: ASX stock picks`}
          description={seo.description}
          items={listed}
        />
      )}

      <div className="sh-kept sh-profile-meta">
        <StrategySwitcher current={seo.slug} />
        <div>
          {strategy?.author && <span>By {strategy.author}</span>}
          <VersionChip version={version} />
          <PicksProvenance
            asOf={data?.asOf ?? ""}
            coverage={data?.fundamentalsCoverageCount ?? 0}
            rowsCount={data?.fundamentalsRowsCount ?? 0}
            universe={data?.universeCount ?? 0}
            version={version}
          />
        </div>
      </div>

      {data ? (
        <>
          <FigureStrip
            label="The strategy at a glance"
            items={[
              {
                label: "Triggered",
                value: formatStatusCount(filterProps.counts.triggered),
                sub: "Passed every core rule",
              },
              {
                label: "In setup",
                value: formatStatusCount(filterProps.counts.setup),
                sub: "Waiting for the trigger",
              },
              {
                label: "Rules",
                value: String(rules.length),
                sub: `${core} core, ${rules.length - core} for the score only`,
              },
              ...(hold
                ? [{ label: "Hold for", value: <span className="sh-figword">{hold}</span> }]
                : []),
            ]}
          />

          <Section id="picks-heading" title="Ranked picks">
            <div className="sh-kept sh-picks">
              <RuleLegend rules={rules} />
              {/* The island's own fallback is what the HTML carries: see the current page. */}
              <PicksSortedView {...filterProps} strategyId={seo.slug} />
            </div>
            <p className="sh-fineprint">
              Pivot is the top of the base: the breakout level, and the exit if the price closes back
              below it. Growth compares the latest reported period with the same span a year earlier:
              TTM is the trailing 12 months, FY a full year, HY a half year, and F marks a figure
              computed from a company filing. &quot;n/a&quot; means we do not hold the figure, never
              that it is zero; &quot;n/m&quot; means it is not meaningful (growth beyond +500% or
              below −95%, or a ratio for a bank, insurer or other financial).
            </p>
          </Section>

          <MarketRegime regime={data.regime} label={`Market regime for ${strategyName}`} />
        </>
      ) : (
        <p className="sh-card sh-muted">
          Picks for this strategy are temporarily unavailable. They refresh automatically. Not
          financial advice.
        </p>
      )}

      {evidence && (
        <div className="sh-kept">
          <EvidenceCard slug={seo.slug} evidence={evidence} />
        </div>
      )}
      {data && strategy && (
        <div className="sh-kept sh-profile-method">
          <StrategyPanel strategy={strategy} />
        </div>
      )}

      <Related
        groups={[
          {
            title: "Other strategies",
            links: seo.related.flatMap((related) => {
              const other = STRATEGIES[related];
              return other ? [{ href: `/strategies/${other.slug}`, label: other.h1 }] : [];
            }),
          },
          {
            title: "More ways to look",
            links: [
              { href: "/strategies", label: "All strategies" },
              { href: "/scans", label: "Short interest scans" },
              { href: "/screener", label: "Stock screener" },
              { href: "/battlegrounds", label: "Short squeeze candidates" },
            ],
          },
        ]}
      />
    </div>
  );
}
