import "~/styles/uplift/places.css";
import Link from "next/link";
import { bailOnEmptyRender } from "~/app/actions/config";
import {
  DESCRIPTION,
  ECONOMY_CHART_SECTIONS,
  ECONOMY_JSON_LD,
  TITLE,
  URL,
  loadEconomyTiles,
} from "~/app/economy/hub";
import { metadata as current } from "~/app/economy/page";
import { EconomyMapExplorer } from "~/@/components/economy/economy-map-loader";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { EconomyLines, NearScreen } from "~/@/components/uplift/places/lazy";
import { PageNote, Sources } from "~/@/components/uplift/places/parts";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { ButtonLink, ChartCard, Section } from "~/@/components/uplift/primitives";
import { GLOBAL_ECONOMY_SERIES, GLOBAL_SERIES_GROUPS } from "~/@/lib/economy/global-series";
import { STATE_NAMES, STATE_SLUGS } from "~/@/lib/economy/map-metrics";
import { ECONOMY_TOPICS, PUBLISHED_ECONOMY_TOPIC_PAIRS } from "~/@/lib/economy/topics";
import { plainTitle } from "~/@/lib/uplift/places";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/economy` in the uplift. The current one is app/economy/page.tsx. */

export const metadata = withShareImage(current, { alt: "Australian Economy Dashboard" });

export const revalidate = 21600;

const CC_BY = "CC BY 4.0";

/** Every group of charts on the page: the Australian ones, then the world's. */
const SECTIONS = [
  ...ECONOMY_CHART_SECTIONS.map((section) => ({
    ...section,
    charts: section.charts.map((chart) => ({ ...chart, licence: CC_BY })),
  })),
  ...GLOBAL_SERIES_GROUPS.map(({ group, title, blurb }) => ({
    title,
    blurb,
    charts: GLOBAL_ECONOMY_SERIES.filter((definition) => definition.group === group).map(
      (definition) => ({ ...definition, ariaLabel: definition.title }),
    ),
  })),
].filter(({ charts }) => charts.length > 0);

const sectionId = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

export default async function EconomyPage() {
  const tiles = await loadEconomyTiles();
  // A failed or cold read must not be kept as the page for the whole window.
  if (tiles.length === 0) await bailOnEmptyRender();

  return (
    <main id="content" className="sh-page sh-page--flat">
      {tiles.length === 0 && <span hidden data-isr-shell="empty" />}
      <LLMMeta
        title={TITLE}
        description={DESCRIPTION}
        url={URL}
        dataSource="ABS, RBA, DCCEEW, World Bank, FRED, OECD"
        dataFrequency="monthly"
        keywords={[
          "Australian economy",
          "RBA cash rate",
          "CPI inflation",
          "unemployment rate",
          "trade balance",
          "iron ore price",
          "gold price",
          "US Treasury yields",
        ]}
      />
      <JsonLd data={ECONOMY_JSON_LD} />

      <PageHead
        kicker="Economy"
        title="Australian economy"
        lead="Rates, prices, labour, trade and petroleum from ABS, RBA and DCCEEW, plus the world commodity prices and US rates the Australian market actually trades against, from the World Bank and FRED."
        art="economy"
        actions={
          <ButtonLink href="/housing" icon="housing">
            House prices tracker
          </ButtonLink>
        }
      />

      {tiles.length === 0 ? (
        <PageNote>The latest figures did not load. The charts below are read on their own.</PageNote>
      ) : (
        <div className="sh-pl-figs3">
          <FigureStrip
            label="The economy at a glance"
            items={tiles.map(({ label, value, sub }) => ({ label, value, sub }))}
          />
        </div>
      )}

      {SECTIONS.slice(0, 1).map((section) => (
        <Charts key={section.title} {...section} lead />
      ))}

      <Section
        id="explore-by-state"
        title="Explore by state"
        sub="Colour the map, hover for detail, click a state to drill down."
      >
        <div className="sh-card sh-pl-map sh-kept">
          <NearScreen tall>
            <EconomyMapExplorer />
          </NearScreen>
        </div>
      </Section>

      {/* In the page's own HTML, as the map above is drawn in the browser only. */}
      <Section
        id="states-by-topic"
        title="Every state, topic by topic"
        sub="Each topic page carries the state's full series family, with the latest values, changes and history."
      >
        <ul className="sh-pl-topics">
          {STATE_SLUGS.map((state) => (
            <li key={state} className="sh-card">
              <h3>
                <Link href={`/economy/${state}`} prefetch={false}>
                  {STATE_NAMES[state]}
                </Link>
              </h3>
              <ul>
                {PUBLISHED_ECONOMY_TOPIC_PAIRS.filter((pair) => pair.state === state).map(
                  ({ topic }) => (
                    <li key={topic}>
                      <Link className="sh-lnk" href={`/economy/${state}/${topic}`} prefetch={false}>
                        {ECONOMY_TOPICS[topic].name}
                      </Link>
                    </li>
                  ),
                )}
              </ul>
            </li>
          ))}
        </ul>
      </Section>

      {SECTIONS.slice(1).map((section) => (
        <Charts key={section.title} {...section} />
      ))}

      <Sources>
        Australian sources: Australian Bureau of Statistics (Consumer Price Index, Labour Force,
        International Trade in Goods, National Accounts), Reserve Bank of Australia (F1.1, F11) and
        the Department of Climate Change, Energy, the Environment and Water (Australian Petroleum
        Statistics), all CC BY 4.0. World commodity prices are the World Bank Commodity Markets
        &ldquo;Pink Sheet&rdquo;, CC BY 4.0. US rates, prices and exchange rates come from FRED
        (Federal Reserve Bank of St. Louis), sourced from the Federal Reserve, the Bureau of Labor
        Statistics and the Energy Information Administration: US government works in the public
        domain. The two China series are OECD, accessed via FRED, redistributed under OECD terms
        with attribution. Latest months may be preliminary. Not financial advice.
      </Sources>
    </main>
  );
}

function Charts({
  title,
  blurb,
  charts,
  lead,
}: (typeof SECTIONS)[number] & {
  /** The first chart takes the full width. */
  lead?: boolean;
}) {
  const id = sectionId(title);
  return (
    <Section id={id} title={plainTitle(title)} sub={plainTitle(blurb)}>
      <div className={lead ? "sh-pl-charts has-lead" : "sh-pl-charts"}>
        {charts.map(({ key, title: name, subtitle, source, licence, format, ariaLabel }) => (
          <ChartCard
            key={key}
            id={`chart-${key.replace(/[^a-z0-9]+/gi, "-")}`}
            title={plainTitle(name)}
            sub={plainTitle(subtitle)}
            foot={plainTitle(`Source: ${source}. ${licence}`)}
          >
            <EconomyLines
              series={[{ key, label: plainTitle(name) }]}
              label={ariaLabel}
              format={format}
            />
          </ChartCard>
        ))}
      </div>
    </Section>
  );
}
