import Link from "next/link";
import type { IconName } from "../icons";
import { IconTile, Section } from "../primitives";

const PAGES: { href: string; title: string; body: string; icon: IconName }[] = [
  { href: "/industry", title: "Industries", body: "Every industry, ranked by average short interest.", icon: "layers" },
  { href: "/pulse", title: "Pulse", body: "Who is adding and who is leaving.", icon: "bolt" },
  { href: "/battlegrounds", title: "Battlegrounds", body: "Crowded shorts and rising prices.", icon: "target" },
  { href: "/themes", title: "Themes", body: "Uranium, lithium, data centres and more.", icon: "grid" },
  { href: "/statistics", title: "Statistics", body: "Short selling across the market, in numbers.", icon: "chart" },
  { href: "/calculators", title: "Calculators", body: "Test a squeeze or a price.", icon: "calculator" },
];

export function GoDeeper() {
  return (
    <Section id="go-deeper" title="Go deeper">
      <ul className="sh-mk-tiles">
        {PAGES.map(({ href, title, body, icon }) => (
          <li key={href} className="sh-card">
            <IconTile name={icon} />
            <h3>
              <Link href={href} prefetch={false}>
                {title}
              </Link>
            </h3>
            <p>{body}</p>
          </li>
        ))}
      </ul>
    </Section>
  );
}
