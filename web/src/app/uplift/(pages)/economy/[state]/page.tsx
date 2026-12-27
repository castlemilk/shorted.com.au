import "~/styles/uplift/places.css";
import { notFound } from "next/navigation";
import { isStateSlug, loadStateEconomy } from "~/app/economy/[state]/load-state";
import { generateMetadata as current } from "~/app/economy/[state]/page";
import { stateEconomyIndicators } from "~/app/economy/[state]/state-metadata";
import { hasLabour } from "~/@/components/economy/availability";
import { stateChartList, type StateChart } from "~/@/components/economy/state-chart-list";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { LLMMeta } from "~/@/components/seo/llm-meta";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { EconomyLines } from "~/@/components/uplift/places/lazy";
import { LinkTiles, Sources } from "~/@/components/uplift/places/parts";
import { StateCrime, StateMarket } from "~/@/components/uplift/places/state-parts";
import { StateSwitch } from "~/@/components/uplift/places/state-switch";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { ChartCard, Icon, Section } from "~/@/components/uplift/primitives";
import { STATE_FINANCE_LINKS } from "~/@/lib/economy/state-finance-links";
import { withShareImage } from "~/@/lib/uplift/share-image";

/** `/economy/[state]` in the uplift. The current one is app/economy/[state]/page.tsx. */

type Params = Parameters<typeof current>[0];

export async function generateMetadata(props: Params) {
  return withShareImage(await current(props), { alt: "Australian state economy — Shorted.com.au" });
}

export const revalidate = 86400;
/** None at build time: the first visitor of each makes it, so the build does not grow twice. */
export function generateStaticParams(): Array<{ state: string }> {
  return [];
}

export default async function EconomyStatePage({ params }: Params) {
  const { state } = await params;
  if (!isStateSlug(state)) notFound();
  const { name, url, chips, topics, jsonLd } = await loadStateEconomy(state);
  const { economy, finances, breakdown } = stateChartList(state);

  return (
    <main id="content" className="sh-page sh-page--flat">
      <LLMMeta
        title={`${name} economy`}
        description={`${name}: ${stateEconomyIndicators(state).join(", ")}, plus the ASX companies operating there.`}
        url={url}
        dataSource="ABS, DCCEEW"
        dataFrequency="monthly / quarterly"
        keywords={[
          `${name} economy`,
          ...(hasLabour(state) ? [`${name} unemployment`] : []),
          `${name} state final demand`,
          `${name} exports`,
        ]}
      />
      <JsonLd data={jsonLd} />
      <BreadcrumbStructuredData
        items={[
          { label: "Economy", href: "/economy" },
          { label: name, href: `/economy/${state}` },
        ]}
      />

      <PageHead
        crumbs={[{ label: "Economy", href: "/economy" }, { label: name }]}
        kicker="Economy"
        title={`${name} economy`}
        lead={`Labour, demand, trade and petroleum for ${name}, plus the ASX companies operating here, from ABS and DCCEEW open data. CC BY 4.0.`}
        actions={<StateSwitch stateCode={state.toUpperCase()} base="/economy" />}
      />

      {chips.length > 0 && (
        <FigureStrip
          label={`${name} at a glance`}
          items={chips.map(({ label, value, sub }) => ({ label, value, sub }))}
        />
      )}

      <Section id="state-charts" title="The economy in charts">
        <Charts charts={economy} />
      </Section>

      <StateCrime state={state} />

      <Section
        id="state-finances"
        title="State finances"
        sub="ABS Government Finance Statistics (general government, quarterly). CC BY 4.0."
      >
        <Charts charts={finances} wideLast />
        <h3 className="sh-pl-subhead">Finances breakdown</h3>
        <Charts charts={breakdown} small />
        <h3 className="sh-pl-subhead">Sources and further reading</h3>
        <ul className="sh-pl-links">
          {STATE_FINANCE_LINKS[state].map((link) => (
            <li key={link.href}>
              <a className="sh-lnk" href={link.href} target="_blank" rel="noopener noreferrer">
                {link.label}
                <Icon name="external" size={14} label="opens in a new tab" />
              </a>
            </li>
          ))}
        </ul>
      </Section>

      <StateMarket state={state} />

      <Section
        id="state-topics"
        title={`${name} economy by topic`}
        sub={`The newest reading of one headline series per topic. Each topic page carries every published series for ${name}, with changes and full history.`}
      >
        <LinkTiles
          items={topics.map(({ slug, title, reading }) => ({
            href: `/economy/${state}/${slug}`,
            title,
            body: reading,
          }))}
        />
      </Section>

      <Section id="housing-context" title="Housing context">
        <LinkTiles
          wide
          items={[
            {
              href: `/housing/${state}`,
              title: `${name} housing map`,
              body: "Compare suburb medians and Census demographics.",
              icon: "housing",
            },
            {
              href: `/price-drops?state=${state}`,
              title: "State-filtered asking-price cuts",
              body: `Where sellers in ${name} are lowering their asking prices.`,
              icon: "trend-down",
            },
          ]}
        />
      </Section>

      <Sources>
        Sources: Australian Bureau of Statistics (Labour Force, National Accounts, International
        Trade in Goods) and the Department of Climate Change, Energy, the Environment and Water
        (Australian Petroleum Statistics). All CC BY 4.0. Latest periods may be preliminary. Not
        financial advice.
      </Sources>
    </main>
  );
}

function Charts({
  charts,
  small,
  wideLast,
}: {
  charts: readonly StateChart[];
  small?: boolean;
  /** The last chart takes the full width. */
  wideLast?: boolean;
}) {
  return (
    <div className={`sh-pl-charts${small ? " is-small" : ""}${wideLast ? " has-wide-last" : ""}`}>
      {charts.map(({ title, series, ariaLabel, format }) => (
        <ChartCard
          key={title}
          id={`chart-${title.toLowerCase().replace(/[^a-z]+/g, "-")}`}
          title={title}
        >
          <EconomyLines
            series={series}
            label={ariaLabel}
            format={format}
            height={small ? 180 : 240}
          />
        </ChartCard>
      ))}
    </div>
  );
}
