import Link from "next/link";
import type { ThemeDefinition } from "~/@/lib/themes/registry";
import type { ThemeHubStat } from "~/app/actions/getThemeData";
import { fixed } from "../format";
import { StockLogo } from "../stock-logo";

const SHOWN = 4;

/** The themes, each with its median short interest and the first stocks in its basket. */
export function ThemeTiles({
  themes,
  stats,
}: {
  themes: readonly ThemeDefinition[];
  stats: Readonly<Record<string, ThemeHubStat>>;
}) {
  return (
    <ul className="sh-ideas" aria-label="Available themes">
      {themes.map((theme) => {
        const stat = stats[theme.slug];
        const codes = theme.tickers.slice(0, SHOWN);
        const count = stat?.constituents ?? theme.tickers.length;
        const more = theme.tickers.length - codes.length;
        return (
          <li key={theme.slug} className="sh-card sh-idea sh-theme">
            <h2>
              <Link href={`/themes/${theme.slug}`} prefetch={false} className="sh-idea-link">
                {theme.h1}
              </Link>
            </h2>
            <p>{theme.dek}</p>
            <dl className="sh-theme-figs">
              {stat && (
                <div>
                  <dt>Median short</dt>
                  <dd className="sh-num">{fixed(stat.medianShortPct, 2)}%</dd>
                </div>
              )}
              <div>
                <dt>Stocks</dt>
                <dd className="sh-num">{count}</dd>
              </div>
            </dl>
            <p className="sh-theme-codes">
              <span className="sh-lstack" aria-hidden>
                {codes.map((code) => (
                  <span key={code} className="sh-lstack-item">
                    <StockLogo code={code} size={26} />
                  </span>
                ))}
              </span>
              <span className="sh-num">
                {codes.join(", ")}
                {more > 0 && ` and ${more} more`}
              </span>
            </p>
          </li>
        );
      })}
    </ul>
  );
}
