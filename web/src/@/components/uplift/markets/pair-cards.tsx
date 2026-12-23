import Link from "next/link";
import type { FeaturedPair } from "~/app/compare/featured-pairs";
import type { TopStock } from "~/@/lib/uplift/top-stocks";
import { fixed } from "../format";
import { Delta, NotComparable } from "../primitives";
import { Sparkline } from "../sparkline";
import { StockLogo } from "../stock-logo";

function PairRow({ code, stock }: { code: string; stock?: TopStock }) {
  return (
    <div className="sh-mk-pairrow">
      <StockLogo code={code} size={32} />
      <span className="sh-mk-pairname">
        <b>{code}</b>
        {stock && <span>{stock.name}</span>}
      </span>
      {stock && (
        <>
          <Sparkline
            values={stock.trend}
            width={72}
            height={26}
            label={`${code} short interest, 1 month`}
          />
          <span>
            <b>{fixed(stock.pct, 2)}%</b>
            {stock.change === null ? (
              <NotComparable note={stock.note ?? "No comparable figure"} />
            ) : (
              <Delta value={stock.change} />
            )}
          </span>
        </>
      )}
    </div>
  );
}

/** Pairs of heavily shorted stocks, each with its two figures. */
export function PairCards({ pairs, stocks }: { pairs: FeaturedPair[]; stocks: TopStock[] }) {
  const byCode = new Map(stocks.map((stock) => [stock.code, stock]));
  return (
    <ul className="sh-mk-pairs">
      {pairs.map(({ slug, a, b, industry }) => (
        <li key={slug} className="sh-card sh-mk-pair">
          <PairRow code={a} stock={byCode.get(a)} />
          <PairRow code={b} stock={byCode.get(b)} />
          <h3>
            <Link href={`/compare/${slug}`} prefetch={false} className="sh-lnk">
              {a} vs {b}
            </Link>
            {industry && <span> in {industry}</span>}
          </h3>
        </li>
      ))}
    </ul>
  );
}
