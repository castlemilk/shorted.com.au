import Link from "next/link";
import { Icon, IconTile, Kicker, Section } from "~/@/components/uplift/primitives";
import type { IconName } from "~/@/components/uplift/icons";

const TILES: { icon: IconName; kicker: string; title: string; body: string; href: string }[] = [
  {
    icon: "target",
    kicker: "Stock picker",
    title: "Strategy picks",
    body: "Dan Zanger’s breakout rules, CAN SLIM, the Minervini trend template, crowded-short breakouts and quality compounders, run over every ASX stock with every rule shown.",
    href: "/strategies",
  },
  {
    icon: "economy",
    kicker: "Macro dashboard",
    title: "Australian economy",
    body: "An interactive state map of unemployment, trade, demand and fuel, with the cash rate and CPI. Open data from the ABS, RBA and DCCEEW.",
    href: "/economy",
  },
  {
    icon: "housing",
    kicker: "Macro dashboard",
    title: "House prices tracker",
    body: "National and suburb-level prices, demographics and drilldown maps, from ABS and RBA data.",
    href: "/housing",
  },
];

export function ProductTiles() {
  return (
    <Section id="more-from-shorted" title="What else Shorted does">
      <ul className="sh-tiles">
        {TILES.map((tile) => (
          <li key={tile.href} className="sh-card sh-tile-card">
            <IconTile name={tile.icon} tone="coral" />
            <Kicker>{tile.kicker}</Kicker>
            <h3>
              <Link href={tile.href} prefetch={false}>
                {tile.title}
                <Icon name="arrow-up-right" size={18} />
              </Link>
            </h3>
            <p className="sh-muted">{tile.body}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
