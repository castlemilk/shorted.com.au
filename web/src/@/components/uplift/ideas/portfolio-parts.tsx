"use client";

import Link from "next/link";
import type { PortfolioHolding } from "~/@/lib/portfolio-service";
import type { StockQuote } from "~/@/lib/stock-data-service";
import { formatPrice } from "~/@/lib/strategies/format";
import { money, signedMoney, type ExposurePart } from "~/@/lib/uplift/portfolio";
import type { PortfolioData, ShortSnapshot } from "~/app/portfolio/components/use-portfolio";
import { fixed, signed } from "../format";
import { BarList } from "../page/bar-list";
import { StockCell } from "../page/stock-cell";
import { FigureStrip, type Figure } from "../figure-strip";
import { Button, ButtonLink, ChartCard, Delta } from "../primitives";
import { StockLogo } from "../stock-logo";

const Pending = () => <span className="sh-pending" aria-label="Loading" role="img" />;

/** What the holdings are worth. `data` is null until prices arrive, and when they could not be read. */
export function PortfolioFigures({
  holdings,
  data,
  priced,
  loading,
}: {
  holdings: readonly PortfolioHolding[];
  data: PortfolioData | null;
  /** How many holdings have a price. */
  priced: number;
  loading: boolean;
}) {
  const missing = loading ? "" : "Market data unavailable";
  // With no price at all the totals are unknown, not nil.
  const totals = priced > 0 ? data : null;
  const none = loading ? <Pending /> : "–";
  const best: Figure = data?.topPerformer
    ? {
        label: "Best performer",
        value: signed(data.topPerformer.percent, 2),
        unit: "%",
        stock: { code: data.topPerformer.symbol.toUpperCase() },
        sub: "Since you bought it",
        href: `/shorts/${data.topPerformer.symbol.toUpperCase()}`,
      }
    : {
        label: "Cost",
        value: money(holdings.reduce((sum, h) => sum + h.averagePrice * h.shares, 0)),
        sub: "What you paid",
      };
  return (
    <FigureStrip
      label="Your portfolio in figures"
      items={[
        {
          label: "Value",
          value: totals ? money(totals.totalValue) : none,
          sub: totals ? `Cost ${money(totals.totalCost)}` : missing,
        },
        {
          label: "Gain",
          value: totals ? signedMoney(totals.totalGainLoss) : none,
          sub: totals ? <Delta value={totals.totalGainLossPercent} unit="%" of="price" /> : missing,
        },
        best,
        {
          label: "Holdings",
          value: String(holdings.length),
          sub:
            totals && priced < holdings.length
              ? `${priced} with a price, counted above`
              : holdings.length === 1
                ? "Stock"
                : "Stocks",
        },
      ]}
    />
  );
}

export function HoldingsTable({
  holdings,
  quotes,
  shorts,
  loading,
  loadingShorts,
  onRemove,
}: {
  holdings: readonly PortfolioHolding[];
  quotes: ReadonlyMap<string, StockQuote>;
  shorts: ReadonlyMap<string, ShortSnapshot>;
  loading: boolean;
  loadingShorts: boolean;
  onRemove: (symbol: string) => void;
}) {
  return (
    <div className="sh-table-wrap" aria-busy={loading || loadingShorts}>
      <table className="sh-table sh-holdings">
        <caption>
          Short is the share of the company sold short, with its change over 30 days under it.
        </caption>
        <thead>
          <tr>
            <th scope="col">Stock</th>
            <th scope="col" className="is-num is-wide">
              Shares
            </th>
            <th scope="col" className="is-num is-wide">
              Average cost
            </th>
            <th scope="col" className="is-num is-wide">
              Price
            </th>
            <th scope="col" className="is-num">
              Value
            </th>
            <th scope="col" className="is-num">
              Gain
            </th>
            <th scope="col" className="is-num">
              Short
            </th>
            <th scope="col" className="is-num">
              <span className="sh-visually-hidden">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {holdings.map((holding) => {
            const code = holding.symbol.toUpperCase();
            const quote = quotes.get(holding.symbol);
            const short = shorts.get(code);
            const cost = holding.averagePrice * holding.shares;
            const value = quote ? quote.price * holding.shares : null;
            const waiting = loading ? <Pending /> : "–";
            return (
              <tr key={holding.symbol}>
                <th scope="row">
                  <StockCell code={code} />
                </th>
                <td className="is-num is-wide">{holding.shares.toLocaleString("en-AU")}</td>
                <td className="is-num is-wide">{formatPrice(holding.averagePrice)}</td>
                <td className="is-num is-wide">{quote ? formatPrice(quote.price) : waiting}</td>
                <td className="is-num">{value === null ? waiting : money(value)}</td>
                <td className="is-num">
                  {value === null ? (
                    waiting
                  ) : (
                    <span className="sh-twoline">
                      {signedMoney(value - cost)}
                      {cost > 0 && (
                        <Delta value={((value - cost) / cost) * 100} unit="%" of="price" />
                      )}
                    </span>
                  )}
                </td>
                <td className="is-num">
                  {short?.shortPct != null ? (
                    <span className="sh-twoline">
                      {fixed(short.shortPct, 2)}%
                      {short.change30dPp !== null && <Delta value={short.change30dPp} />}
                    </span>
                  ) : loadingShorts ? (
                    <Pending />
                  ) : (
                    "–"
                  )}
                </td>
                <td className="is-num">
                  <span className="sh-rowtools">
                    <ButtonLink
                      href={`/alerts?stock=${encodeURIComponent(code)}&condition=short-interest-rises&threshold=1.5`}
                      variant="ghost"
                      size="sm"
                      icon="alert"
                      aria-label={`Set a short interest alert on ${code}`}
                      title={`Set a short interest alert on ${code}`}
                    />
                    <Button
                      variant="ghost"
                      size="sm"
                      icon="close"
                      aria-label={`Remove ${code} from the portfolio`}
                      title={`Remove ${code}`}
                      onClick={() => onRemove(holding.symbol)}
                    />
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Which holdings the portfolio's short interest comes from. */
export function ExposureByStock({
  parts,
  weighted,
}: {
  parts: readonly ExposurePart[];
  weighted: number;
}) {
  return (
    <ChartCard
      id="exposure"
      title="Your short exposure by stock"
      sub={`Each holding’s part of the ${fixed(weighted, 2)}%.`}
      foot="Weight in the portfolio, times short interest."
    >
      <BarList
        label="Your short exposure by stock"
        items={parts.map(({ code, points }) => ({
          key: code,
          name: (
            <Link href={`/shorts/${code}`} prefetch={false} className="sh-iconcell">
              <StockLogo code={code} size={20} />
              {code}
            </Link>
          ),
          value: points,
          text: `${fixed(points, 2)} pp`,
        }))}
      />
    </ChartCard>
  );
}
