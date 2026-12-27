import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { Icon, SectorIcon } from "./primitives";
import { Sparkline } from "./sparkline";
import { StockLogo } from "./stock-logo";

export interface Figure {
  label: string;
  /** What the label leaves out: over which stocks, over how long. */
  note?: string;
  value: ReactNode;
  unit?: string;
  sub?: ReactNode;
  href?: string;
  /** The company the figure is about. `sub` takes the place of its name on the second line. */
  stock?: { code: string; name?: string };
  /** The figure over its period, oldest first. */
  trend?: readonly number[];
  /** The companies a count is of: the first few are shown. */
  logos?: readonly string[];
  /** The industry the figure is about. */
  industry?: string;
}

const MOST_LOGOS = 4;

/** More than a third of a phone's width holds: a company, a price of a million, or a date. */
const needsRoom = ({ value, unit = "", stock }: Figure) =>
  stock !== undefined ||
  ((typeof value === "string" || typeof value === "number") && `${value}${unit}`.length > 6);

/**
 * Key figures in one card, split by hairlines: four to a row, two by two on a phone. Each reads
 * the same way: what it is, the figure with its trend or the companies it counts, then whose it is.
 */
export function FigureStrip({ label, items }: { label: string; items: Figure[] }) {
  return (
    <section
      className="sh-figs sh-figs--cols sh-figs--dense"
      data-cols={Math.min(items.length, 4)}
      data-long={items.some(needsRoom) || undefined}
      style={{ "--figs-cols": Math.min(items.length, 4) } as CSSProperties}
      aria-label={label}
    >
      {items.map((item) =>
        item.href ? (
          <Link key={item.label} href={item.href} prefetch={false} className="sh-fig sh-fig--link">
            <Body {...item} />
            <Icon name="arrow-up-right" size={14} className="sh-fig-go" />
          </Link>
        ) : (
          <div key={item.label} className="sh-fig">
            <Body {...item} />
          </div>
        ),
      )}
    </section>
  );
}

function Body({ label, note, value, unit, sub, stock, trend, logos = [], industry }: Figure) {
  return (
    <>
      <span className="sh-fig-label">
        {label}
        {note && <span className="sh-fig-note"> {note}</span>}
      </span>
      <span className="sh-fig-value">
        <span className="sh-fig-num">
          {value}
          {unit && <span className="sh-fig-unit">{unit}</span>}
        </span>
        {/* The figure says it in words. The line and the logos are for the eye. */}
        {trend && trend.length > 2 && (
          <span className="sh-fig-trend" aria-hidden>
            <Sparkline values={trend} width={72} height={26} label={label} />
          </span>
        )}
        {logos.length > 0 && (
          <span className="sh-fig-logos" aria-hidden>
            {logos.slice(0, MOST_LOGOS).map((code) => (
              <StockLogo key={code} code={code} size={22} />
            ))}
          </span>
        )}
      </span>
      {stock ? (
        <span className="sh-fig-sub sh-fig-who">
          <StockLogo code={stock.code} size={32} />
          <span className="sh-fig-name">
            <span>
              <b>{stock.code}</b>
              {sub && stock.name && ` ${stock.name}`}
            </span>
            <span>{sub ?? stock.name}</span>
          </span>
        </span>
      ) : industry ? (
        <span className="sh-fig-sub sh-fig-who">
          <SectorIcon industry={industry} size={32} />
          <span className="sh-fig-name">
            <span>{industry}</span>
            <span>{sub}</span>
          </span>
        </span>
      ) : (
        <span className="sh-fig-sub">{sub}</span>
      )}
    </>
  );
}
