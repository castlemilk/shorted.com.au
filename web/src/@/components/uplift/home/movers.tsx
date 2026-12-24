import Link from "next/link";
import { seriesDates, type HomeRow } from "~/@/lib/uplift/home-shorts";
import { fixed } from "../format";
import { Delta } from "../primitives";
import { Sparkline } from "../sparkline";
import { StockLogo } from "../stock-logo";

/** One side of the month's biggest moves: five stocks, largest first. */
export function MoversCard({ title, rows }: { title: string; rows: HomeRow[] }) {
  return (
    <section className="sh-card sh-movers" aria-label={title}>
      <h3>{title}</h3>
      <ol>
        {rows.map((row) => (
          <li key={row.code}>
            <Link href={`/shorts/${row.code}`} prefetch={false}>
              <StockLogo code={row.code} size={28} />
              <span className="sh-slist-id">
                <span className="sh-ticker-code">{row.code}</span>
                <span className="sh-slist-name">{row.name}</span>
              </span>
              <span className="sh-num">{fixed(row.pct, 2)}%</span>
              <Delta value={row.change ?? 0} />
              <span className="sh-movers-trend">
                <Sparkline
                  values={row.series.values}
                  dates={seriesDates(row.series)}
                  width={96}
                  height={28}
                  label={`${row.code} short interest, 1 month`}
                />
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
