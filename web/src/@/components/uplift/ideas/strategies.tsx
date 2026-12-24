import Link from "next/link";
import {
  LADDER_DOMAIN_PCT,
  REGIME_WORD,
  ladderMarks,
} from "~/@/components/picks/regime-banner";
import { StrategyArtPlate } from "~/@/components/picks/strategy-art";
import { StatusTape } from "~/@/components/picks/strategy-card";
import {
  firstNonEmpty,
  formatIndexLevel,
  formatIsoDate,
  formatSigned,
  indexLabel,
  pctVersus,
} from "~/@/lib/strategies/format";
import { STATUS_LABELS, formatStatusCount } from "~/@/lib/strategies/shortlist";
import { strategyTabHref } from "~/@/lib/strategies/strategy-tabs";
import type { MarketRegimeView } from "~/@/lib/strategies/types";
import { strategyTerms, type StrategyTile } from "~/@/lib/uplift/strategies";
import { cx } from "../format";
import { ButtonLink, Kicker } from "../primitives";
import { StockLogo } from "../stock-logo";

/** The market's direction, which every strategy reads before anything else. */
export function MarketRegime({
  regime,
  label = "Market regime",
}: {
  regime: MarketRegimeView | null;
  label?: string;
}) {
  const word = regime?.regime ? REGIME_WORD[regime.regime] : "Unavailable";
  const asOf = formatIsoDate(regime?.asOf);
  const marks = regime?.regime ? ladderMarks(regime) : null;
  return (
    <section className="sh-card sh-regime" aria-label={label}>
      <div className="sh-regime-main">
        <Kicker>Market regime, {indexLabel(regime?.indexCode ?? "XJO")}</Kicker>
        <p className="sh-regime-word">
          <b>{word}</b>
          {regime && asOf && (
            <span>
              as of <time dateTime={regime.asOf}>{asOf}</time>
            </span>
          )}
        </p>
        <p className="sh-regime-verdict">
          {firstNonEmpty(
            regime?.verdict,
            "Market regime unavailable: the index trend cannot be read right now.",
          )}
        </p>
      </div>
      {regime?.regime && (
        <div className="sh-regime-side">
          <dl className="sh-regime-figs">
            {[
              ["Close", formatIndexLevel(regime.close)],
              ["Against 50-day", formatSigned(pctVersus(regime.close, regime.sma50))],
              ["Against 200-day", formatSigned(pctVersus(regime.close, regime.sma200))],
              ["Off 52-week high", formatSigned(regime.pctOff52wHigh)],
            ].map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd className="sh-num">{value}</dd>
              </div>
            ))}
          </dl>
          {marks?.needle != null && (
            // The figures above, on one scale: 12% either side of the 200-day average.
            <div className="sh-regime-ladder" aria-hidden>
              <span className="sh-regime-edge">−{LADDER_DOMAIN_PCT}%</span>
              <span className="sh-regime-track">
                <i className="is-200" style={{ left: "50%" }} />
                {marks.sma50 !== null && <i className="is-50" style={{ left: `${marks.sma50}%` }} />}
                {marks.high !== null && <i className="is-high" style={{ left: `${marks.high}%` }} />}
                <i className="is-close" style={{ left: `${marks.needle}%` }} />
              </span>
              <span className="sh-regime-edge">+{LADDER_DOMAIN_PCT}%</span>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function Terms({ tile }: { tile: StrategyTile }) {
  const terms = strategyTerms(tile);
  return terms ? <p className="sh-idea-terms">{terms}</p> : null;
}

function Counts({ tile }: { tile: StrategyTile }) {
  if (!tile.counts) return null;
  const { counts } = tile;
  return (
    <div className="sh-idea-counts">
      <dl>
        {(["triggered", "setup"] as const).map((status) => (
          <div key={status}>
            <dt>{STATUS_LABELS[status]}</dt>
            <dd className="sh-num">{formatStatusCount(counts[status])}</dd>
          </div>
        ))}
      </dl>
      <StatusTape counts={counts} ranked={tile.ranked ?? 0} />
    </div>
  );
}

function Leaders({ tile }: { tile: StrategyTile }) {
  if (!tile.counts) return null;
  if (tile.leaders.length === 0) {
    return <p className="sh-idea-none">No stock is triggered or set up today.</p>;
  }
  return (
    <ul className="sh-idea-leaders" aria-label={`Top ${tile.name} picks`}>
      {tile.leaders.map(({ code, name, status }) => (
        <li key={code}>
          <Link href={`/shorts/${code}`} prefetch={false}>
            <StockLogo code={code} size={22} />
            <b>{code}</b>
            <span>{name}</span>
          </Link>
          <span className={cx("sh-badge", status === "triggered" ? "sh-badge--coral" : "sh-badge--outline")}>
            {STATUS_LABELS[status]}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Shorted's own strategy, across the page. */
export function OwnStrategy({ tile }: { tile: StrategyTile }) {
  return (
    <section
      className="sh-card sh-idea-own"
      aria-labelledby={`strategy-${tile.slug}`}
      data-scene-stage=""
    >
      <div className="sh-idea-art">
        <StrategyArtPlate slug={tile.slug} />
      </div>
      <div className="sh-idea-own-body">
        {tile.author && <Kicker>{tile.author}</Kicker>}
        <h2 id={`strategy-${tile.slug}`}>
          <Link href={`/strategies/${tile.slug}`} prefetch={false}>
            {tile.name}
          </Link>
        </h2>
        <p className="sh-idea-lead">{tile.tagline}</p>
        <Terms tile={tile} />
        <Counts tile={tile} />
        <Leaders tile={tile} />
        <div className="sh-actions">
          <ButtonLink href={`/strategies/${tile.slug}`} variant="primary" iconRight="arrow-right">
            See the picks
          </ButtonLink>
          <ButtonLink href={strategyTabHref(tile.slug, "backtest")} variant="ghost" icon="backtest">
            Backtest
          </ButtonLink>
        </div>
      </div>
    </section>
  );
}

export function StrategyTiles({ tiles }: { tiles: readonly StrategyTile[] }) {
  return (
    <ul className="sh-ideas sh-ideas--two">
      {tiles.map((tile) => (
        <li key={tile.slug} className="sh-card sh-idea" data-scene-stage="">
          <div className="sh-idea-art">
            <StrategyArtPlate slug={tile.slug} />
          </div>
          <div className="sh-idea-body">
            {tile.author && <Kicker>{tile.author}</Kicker>}
            <h3>
              <Link href={`/strategies/${tile.slug}`} prefetch={false} className="sh-idea-link">
                {tile.name}
              </Link>
            </h3>
            <p>{tile.tagline}</p>
            <Terms tile={tile} />
            <Counts tile={tile} />
            <Leaders tile={tile} />
          </div>
        </li>
      ))}
    </ul>
  );
}
