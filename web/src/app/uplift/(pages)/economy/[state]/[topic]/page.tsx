import "~/styles/uplift/places.css";
import Link from "next/link";
import {
  adjustmentLabel,
  displayMetadata,
  exposureBand,
  formatChange,
  formatForUnit,
  formatPeriod,
  loadEconomyTopic,
  resolveRoute,
  seriesName,
} from "~/app/economy/[state]/[topic]/load-topic";
import { generateMetadata as current } from "~/app/economy/[state]/[topic]/page";
import type { EconomyTopicSeriesSnapshot } from "~/app/actions/getEconomyTopic";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { GivenLines } from "~/@/components/uplift/places/lazy";
import { Facts, LinkGroups, PageNote, Sources } from "~/@/components/uplift/places/parts";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { ChartCard, Section, TextLink } from "~/@/components/uplift/primitives";
import { ECONOMY_SERIES_FORMATTERS, STATE_NAMES } from "~/@/lib/economy/map-metrics";
import { ECONOMY_TOPICS, PUBLISHED_ECONOMY_TOPIC_PAIRS } from "~/@/lib/economy/topics";
import { plainTitle } from "~/@/lib/uplift/places";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/economy/[state]/[topic]` in the uplift. The current one is app/economy/[state]/[topic]/page.tsx. */

type Params = Parameters<typeof current>[0];

export async function generateMetadata(props: Params) {
  return withShareImage(await current(props), {
    alt: "Australian state economy topic data — Shorted.com.au",
  });
}

export const revalidate = 86400;
export const maxDuration = 60;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ state: string; topic: string }> {
  return [];
}

/** A series' newest figure, and how far it moved from the one before. */
function reading(series: EconomyTopicSeriesSnapshot) {
  const format = formatForUnit(series.unit);
  const latest = series.observations.at(-1);
  const prior = series.observations.at(-2);
  return {
    format,
    latest: latest && {
      value: ECONOMY_SERIES_FORMATTERS[format](latest.value),
      period: formatPeriod(latest.period),
    },
    change:
      latest && prior
        ? {
            value: formatChange(latest.value - prior.value, format),
            from: formatPeriod(prior.period),
          }
        : undefined,
  };
}

const seriesId = (series: EconomyTopicSeriesSnapshot) =>
  `series-${series.seriesKey.replace(/[^a-z0-9]+/gi, "-")}`;

export default async function EconomyTopicPage({ params }: Params) {
  const { state: stateValue, topic } = await params;
  const { state, definition } = resolveRoute(stateValue, topic);
  const { stateName, copy, url, series, companies, sources, frequencies, breadcrumbItems, jsonLd } =
    await loadEconomyTopic(state, definition);
  const otherStates = PUBLISHED_ECONOMY_TOPIC_PAIRS.filter(
    (pair) => pair.topic === definition.slug && pair.state !== state,
  );
  const otherTopics = PUBLISHED_ECONOMY_TOPIC_PAIRS.filter(
    (pair) => pair.state === state && pair.topic !== definition.slug,
  );

  return (
    <main id="content" className="sh-page sh-page--flat">
      <LLMMeta
        title={copy.h1}
        description={copy.description}
        url={url}
        dataSource={sources.join(", ") || "Official economic series"}
        dataFrequency={frequencies.join(" / ") || "varies by series"}
        keywords={copy.keywords}
      />
      <BreadcrumbStructuredData items={breadcrumbItems} />
      <JsonLd data={jsonLd} />

      <PageHead
        crumbs={[
          { label: "Economy", href: "/economy" },
          { label: stateName, href: `/economy/${state}` },
          { label: definition.name },
        ]}
        kicker={`${stateName} economy`}
        title={copy.h1}
        lead={copy.lede}
      />

      {series.length === 0 ? (
        <PageNote>
          Economic series are temporarily unavailable. This page will retry without caching an empty
          result.
        </PageNote>
      ) : (
        <>
          <FigureStrip
            label="The newest readings"
            items={series.slice(0, 4).flatMap((item) => {
              const { latest, change } = reading(item);
              if (!latest) return [];
              return [
                {
                  label: plainTitle(seriesName(item)),
                  value: latest.value,
                  sub: change
                    ? `${latest.period}, ${change.value} from ${change.from}`
                    : latest.period,
                  href: `#${seriesId(item)}`,
                },
              ];
            })}
          />
          <p className="sh-pl-count">
            {series.length} published series
            {sources.length > 0 ? ` · ${sources.join(", ")}` : ""}
          </p>
          {series.map((item) => (
            <Series key={item.seriesKey} series={item} stateName={stateName} />
          ))}
        </>
      )}

      <Section id="about-topic" title={`About ${definition.name.toLowerCase()}`}>
        <p className="sh-pl-prose">{definition.explainer}</p>
      </Section>

      {companies.length > 0 && (
        <Section
          id="state-companies"
          title={`ASX companies operating in ${stateName}`}
          sub="Coarse operating-exposure bands are AI estimates based on public company information. Headquarters-only matches are withheld."
        >
          <ul className="sh-pl-tiles">
            {companies.map((company) => (
              <li key={company.stockCode} className="sh-card">
                <h3>
                  <Link href={`/shorts/${company.stockCode}`} prefetch={false}>
                    <span className="sh-num">{company.stockCode}</span> {company.companyName}
                  </Link>
                </h3>
                {company.industry && <p>{company.industry}</p>}
                <p>
                  <strong>{exposureBand(company.weight)}</strong>
                </p>
                <p>Basis: {company.basis}</p>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section id="related-economy" title="Explore related economy data">
        <LinkGroups
          groups={[
            {
              title: `${definition.name} in other states`,
              links: otherStates.map((pair) => ({
                href: `/economy/${pair.state}/${pair.topic}`,
                label: STATE_NAMES[pair.state],
              })),
            },
            {
              title: `More ${stateName} topics`,
              links: otherTopics.map((pair) => ({
                href: `/economy/${pair.state}/${pair.topic}`,
                label: ECONOMY_TOPICS[pair.topic].name,
              })),
            },
          ]}
        />
        <TextLink href={`/economy/${state}`}>Back to the {stateName} economy overview</TextLink>
      </Section>

      <Sources>
        Every chart reports its source, unit, frequency, adjustment and source licence from the
        economic-series catalogue. Latest periods may be preliminary or revised by the publisher.
        Historical data only; not a forecast or financial advice.
      </Sources>
    </main>
  );
}

/** One series: its history, and what the catalogue says about it. */
function Series({ series, stateName }: { series: EconomyTopicSeriesSnapshot; stateName: string }) {
  const label = seriesName(series);
  const { format, latest, change } = reading(series);
  return (
    <div className="sh-cols sh-cols--wide-left">
      <ChartCard
        id={seriesId(series)}
        title={plainTitle(label)}
        sub={<code>{series.seriesKey}</code>}
      >
        <GivenLines
          lines={[{ label: plainTitle(label), points: series.observations }]}
          label={`${stateName} ${plainTitle(label).toLowerCase()} history`}
          format={{ of: "economy", as: format }}
          height={280}
        />
      </ChartCard>
      <Facts
        items={[
          ...(latest
            ? [
                { label: "Latest value", value: latest.value, note: latest.period },
                {
                  label: "Change from prior period",
                  value: change?.value ?? "Not available",
                  note: change && `from ${change.from}`,
                },
              ]
            : []),
          { label: "Unit", value: series.unit || "Not specified" },
          { label: "Frequency", value: displayMetadata(series.frequency) },
          { label: "Adjustment", value: adjustmentLabel(series.adjustment) },
          {
            label: "Latest catalog period",
            value: series.latestPeriod ? formatPeriod(series.latestPeriod) : "Not specified",
          },
          { label: "Source", value: series.sourceKey || "Not specified" },
          { label: "Source licence", value: series.sourceLicence || "Not specified" },
        ]}
      />
    </div>
  );
}
