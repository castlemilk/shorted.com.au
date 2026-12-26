import "~/styles/uplift/ideas.css";
import "~/styles/uplift/tools2.css";
import { metadata as current } from "~/app/seasonality/page";
import { articleSchema, faqSchema } from "~/app/seasonality/schema";
import { BreadcrumbStructuredData } from "~/@/components/seo/breadcrumbs";
import { JsonLd } from "~/@/components/seo/json-ld";
import { Related } from "~/@/components/uplift/ideas/related";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Disclosure, Section, TextLink } from "~/@/components/uplift/primitives";
import { withShareImage } from "~/@/lib/uplift/share-image";

/**
 * `/seasonality` in the uplift. The current one is app/seasonality/page.tsx: its guide, its
 * questions (in its structured data only, there) and first the same windows as a table.
 */

export const metadata = withShareImage(current, { alt: "ASX Seasonality" });

const WINDOWS = [
  {
    href: "#earnings",
    name: "Earnings season",
    when: "August and February",
    what: "Short interest drifts higher in the 4 to 6 weeks before a company reports.",
  },
  {
    href: "#dividends",
    name: "Dividend dates",
    when: "Around each ex-dividend date",
    what: "Short interest tends to dip in the week of ex-date and recover the week after.",
  },
  {
    href: "#tax-loss",
    name: "Tax-loss selling",
    when: "Late May to June",
    what: "Shorts in the year’s worst performers peak in June, then unwind into July.",
  },
  {
    href: "#commodities",
    name: "Commodity cycles",
    when: "With each commodity’s demand",
    what: "Shorts in single-commodity producers track the commodity’s own season.",
  },
  {
    href: "#rebalances",
    name: "Index rebalances",
    when: "Quarterly",
    what: "Shorts sometimes shrink in stocks promoted to an index, and grow in those demoted.",
  },
];

export default function SeasonalityPage() {
  return (
    <main id="content" className="sh-page sh-page--flat">
      <BreadcrumbStructuredData items={[{ label: "Seasonality", href: "/seasonality" }]} />
      <JsonLd data={articleSchema} />
      <JsonLd data={faqSchema} />

      <PageHead
        kicker="Research"
        title="ASX short interest seasonality"
        lead="Calendar patterns in short selling on the ASX: earnings windows, dividend dates, commodity cycles, tax-loss selling, and end-of-financial-year effects. Reference guide published by the Shorted team."
      />

      <div className="sh-table-wrap">
        <table className="sh-table">
          <caption>The five patterns. Each is a tendency, not a rule.</caption>
          <thead>
            <tr>
              <th scope="col">Pattern</th>
              <th scope="col">When</th>
              <th scope="col" className="is-wide">
                What tends to happen
              </th>
            </tr>
          </thead>
          <tbody>
            {WINDOWS.map(({ href, name, when, what }) => (
              <tr key={href}>
                <th scope="row">
                  <a className="sh-lnk" href={href}>
                    {name}
                  </a>
                </th>
                <td>{when}</td>
                <td className="is-wide">{what}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Section id="why" title="Why seasonality exists">
        <div className="sh-prose">
          <p>
            Short interest is not a random walk. Many of the fund flows that drive short positioning are
            tied to the calendar: companies report results on fixed schedules, dividends go ex on known
            dates, the Australian financial year ends 30 June, RBA meetings cluster on the first Tuesday
            of most months, and commodity demand follows northern-hemisphere winter, Chinese New Year,
            and harvest seasons. The result is a set of recurring patterns visible in ASIC’s daily short
            position reports.
          </p>
          <p>
            Seasonality is a <em>tendency</em>, not a rule. Stock-specific news, macro shocks, and regime
            changes routinely override the pattern in any given cycle. We reference seasonality as one
            lens among many, not as a trading signal: see our{" "}
            <TextLink href="/disclaimer">disclaimer</TextLink>.
          </p>
        </div>
      </Section>

      <Section id="earnings" title="Earnings season">
        <div className="sh-prose">
          <p>
            ASX-listed companies reporting on the standard June balance date publish full-year results in
            August and half-year results in February. In the weeks before each reporting window, funds
            taking a directional view on results commonly build short positions in names they expect to
            miss, cut guidance, or disappoint on outlook. This shows up as a{" "}
            <strong>pre-earnings drift higher</strong> in reported short interest across the 4 to 6 weeks
            leading into the company’s report date.
          </p>
          <p>
            The pattern is most visible in consumer-facing stocks with elevated narrative risk (retail,
            discretionary, travel, consumer tech) and in banks during the half-year reporting windows (May
            and November for the big four). Index heavyweights with split reporting dates can pull
            sector-level aggregates in multiple directions at once.
          </p>
        </div>
      </Section>

      <Section id="dividends" title="Dividend dates">
        <div className="sh-prose">
          <p>
            A short seller holding a position on the ex-dividend date is contractually liable to pay the
            dividend to the stock lender. For franked dividends this creates additional complication
            because franking credits are not transferable. Some funds therefore close short positions a day
            or two before ex-date and reopen after the dividend drop; others hold through for strategy
            reasons.
          </p>
          <p>
            The practical effect is visible in ASX index heavyweights with large semi-annual dividends,
            banks and Telstra in particular, where short interest tends to dip in the week of ex-date and
            recover into the following week. Because ASIC data is reported T+4, the dip may show up a few
            trading days after the calendar ex-date.
          </p>
        </div>
      </Section>

      <Section id="tax-loss" title="Tax-loss selling and the end of the financial year">
        <div className="sh-prose">
          <p>
            The Australian financial year ends 30 June. Investors who hold losing positions often sell
            before year end to realise capital losses they can net against capital gains, “tax-loss
            selling.” Stocks that have underperformed year-to-date therefore tend to see extra selling
            pressure in late May and June, and short sellers often position for continued weakness.
          </p>
          <p>
            The ASIC reports usually show <strong>elevated short interest peaks in June</strong> for the
            worst-performing names of the financial year, which then unwind into July once the tax
            incentive disappears and the stocks sometimes snap back on short-covering. Shorted’s monthly
            reports typically highlight this pattern in the June and July issues.
          </p>
        </div>
      </Section>

      <Section id="commodities" title="Commodity cycles in resource stocks">
        <div className="sh-prose">
          <p>
            Iron ore prices have a well-documented cycle tied to Chinese steel production: weaker demand
            over Lunar New Year (late January to mid-February) and a traditional pick-up into the
            construction build-out through Q2 and Q3. LNG and thermal coal demand spikes with
            northern-hemisphere winter. Agricultural commodities move with southern-hemisphere harvest
            windows.
          </p>
          <p>
            ASX-listed miners, energy producers, and agribusinesses often have short interest that tracks
            the underlying commodity’s own seasonality. The pattern is strongest in pure-play producers
            with single-commodity exposure and weakest in diversified conglomerates where multiple cycles
            offset.
          </p>
        </div>
      </Section>

      <Section id="rebalances" title="Index rebalances and end-of-quarter effects">
        <div className="sh-prose">
          <p>
            S&amp;P/ASX index rebalances happen quarterly and can trigger mechanical flows around inclusion
            and exclusion dates as passive funds adjust. Stocks promoted into the ASX 200 or 300 sometimes
            see short interest compress as index demand absorbs available float; stocks demoted sometimes
            see it expand.
          </p>
          <p>
            End-of-quarter and end-of-month windows can also produce short-interest drift from
            portfolio-level risk rebalancing by institutional funds. These effects are usually second-order
            compared to the patterns above.
          </p>
        </div>
      </Section>

      <Section id="reading" title="How to read seasonality on Shorted">
        <div className="sh-prose">
          <p>
            Every <TextLink href="/shorts/BHP">stock page</TextLink> on Shorted renders a multi-year short
            position chart from ASIC data. Scrub the chart and look for peaks and troughs that recur in the
            same month each year. Our <TextLink href="/reports">weekly and monthly reports</TextLink> also
            flag movers within each window so the sector-level effects are easy to see over time.
          </p>
        </div>
      </Section>

      <Section id="caveats" title="Caveats">
        <ul className="sh-prose sh-t2-list">
          <li>Past seasonal patterns do not guarantee future behaviour.</li>
          <li>ASIC data is delayed T+4: intra-event fine timing is not resolvable.</li>
          <li>
            Short positions below the <TextLink href="/methodology">reporting threshold</TextLink> do not
            appear in ASIC’s dataset and are invisible to seasonality analysis on this site.
          </li>
          <li>
            Shorted does not provide personal financial advice. See our{" "}
            <TextLink href="/disclaimer">disclaimer</TextLink>.
          </li>
        </ul>
      </Section>

      <Section id="questions" title="Questions">
        <div>
          {faqSchema.mainEntity.map(({ name, acceptedAnswer }) => (
            <Disclosure key={name} title={name}>
              <p>{acceptedAnswer.text}</p>
            </Disclosure>
          ))}
        </div>
      </Section>

      <Related
        groups={[
          {
            title: "The mechanics in more detail",
            links: [
              {
                href: "/learn/reading-short-interest-changes",
                label: "Interpreting short interest changes over time",
              },
              { href: "/learn/sector-analysis-short-selling", label: "Sector analysis for short selling" },
              { href: "/learn/understanding-t4-delay", label: "Understanding ASIC’s T+4 delay" },
              { href: "/learn/short-squeeze-mechanics", label: "Short squeeze mechanics explained" },
            ],
          },
        ]}
      />
      <p className="sh-section-sub">
        Questions about this guide? Email{" "}
        <a className="sh-lnk" href="mailto:support@shorted.com.au">
          support@shorted.com.au
        </a>
        . See also our <TextLink href="/methodology">methodology</TextLink>.
      </p>
    </main>
  );
}
