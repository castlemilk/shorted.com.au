import type { IndustryStats } from "~/app/actions/industry/getIndustryData";
import { INDUSTRY_CAP } from "~/@/lib/uplift/markets";
import { fixed } from "../format";
import { BarList } from "../page/bar-list";
import { ChartCard, Section, SectorIcon, TextLink } from "../primitives";
import { SecurityCell } from "./security-cell";

/** Said wherever an industry's average is shown. */
export const AVERAGE_COVERS = `An average counts every company in the industry with a reported short position, not only the heavily shorted ones. The data carries at most ${INDUSTRY_CAP} for each industry, so a larger industry is the average of its ${INDUSTRY_CAP} most shorted.`;

/** Industries by average short interest: the ten highest drawn, then all of them in a table. */
export function IndustryRanking({ industries }: { industries: IndustryStats[] }) {
  const ranked = [...industries].sort((a, b) => b.avgShortPercent - a.avgShortPercent);
  const drawn = ranked.slice(0, 10);
  return (
    <>
      <ChartCard
        id="industry-average"
        title="Average short position"
        sub={`The ${drawn.length} industries with the highest average, as a percentage of shares on issue.`}
        foot="Source: ASIC daily short position reports, published four trading days later."
      >
        <div className="sh-mk-bars">
          <BarList
            label="Average short position by industry"
            items={drawn.map((industry) => ({
              key: industry.slug,
              name: (
                <>
                  <SectorIcon industry={industry.name} size={22} />
                  <span title={industry.name}>{industry.name}</span>
                </>
              ),
              value: industry.avgShortPercent,
              text: `${fixed(industry.avgShortPercent, 2)}%`,
            }))}
          />
        </div>
      </ChartCard>

      <Section id="all-industries" title="All industries" sub={AVERAGE_COVERS}>
        <div className="sh-table-wrap">
          <table className="sh-table">
            <thead>
              <tr>
                <th scope="col" className="is-wide">
                  #
                </th>
                <th scope="col">Industry</th>
                <th scope="col" className="is-num">
                  Average
                </th>
                <th scope="col" className="is-num is-wide">
                  Stocks tracked
                </th>
                <th scope="col" className="is-wide">
                  Most shorted
                </th>
                <th scope="col" className="is-num is-wide">
                  Short
                </th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((industry, index) => (
                <tr key={industry.slug}>
                  <td className="sh-rank sh-num is-wide">{index + 1}</td>
                  <th scope="row">
                    <span className="sh-iconcell">
                      <SectorIcon industry={industry.name} size={28} />
                      <span>
                        <TextLink href={`/industry/${industry.slug}`}>{industry.name}</TextLink>
                        {industry.topStock && (
                          <span className="sh-mk-under sh-mk-narrow">
                            {industry.stockCount} stocks, {industry.topStock.code} most at{" "}
                            {fixed(industry.topStock.shortPercent, 2)}%
                          </span>
                        )}
                      </span>
                    </span>
                  </th>
                  <td className="is-num">{fixed(industry.avgShortPercent, 2)}%</td>
                  <td className="is-num is-wide">{industry.stockCount}</td>
                  <td className="is-wide">
                    {industry.topStock ? <SecurityCell code={industry.topStock.code} /> : "–"}
                  </td>
                  <td className="is-num is-wide">
                    {industry.topStock ? `${fixed(industry.topStock.shortPercent, 2)}%` : "–"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>
    </>
  );
}
