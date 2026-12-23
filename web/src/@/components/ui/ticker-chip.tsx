import Link from "next/link";

import { cn } from "@/lib/utils";
import { Delta, type DeltaColourBy } from "./delta";
import { StockLogo } from "./stock-logo";

export interface TickerChipProps {
  /** The ASX code. */
  code: string;
  /** The company name, muted after the code. */
  name?: string;
  /** Makes the chip a link. A stock link is `stockTabHref(code, "overview")`. */
  href?: string;
  /** The logo URL. Missing or null: the initials tile. false: no logo at all. */
  logoSrc?: string | null | false;
  /** A change to show after the name. Leave out for none; null renders n/a (the figure was expected). */
  change?: number | null;
  /** The change's unit. Default "%". */
  changeUnit?: string;
  /** The direction rule for the change. Default "price". */
  colourBy?: DeltaColourBy;
  size?: "md" | "lg";
  className?: string;
}

/** A stock as a compact chip: logo, code, name and an optional change. A link when `href` is given. */
export function TickerChip({
  code,
  name,
  href,
  logoSrc,
  change,
  changeUnit = "%",
  colourBy = "price",
  size = "md",
  className,
}: TickerChipProps) {
  const large = size === "lg";
  const classes = cn(
    "inline-flex max-w-full items-center gap-2 rounded-[6px] border border-border bg-card text-foreground no-underline",
    large ? "h-9 px-3.5 text-sm" : "h-7 px-2.5 text-[13px]",
    href &&
      "transition-colors duration-fast ease-out hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
    className,
  );

  const inner = (
    <>
      {logoSrc === false ? null : (
        <StockLogo code={code} src={logoSrc} size={large ? 22 : 18} className="-ml-[5px]" />
      )}
      <span className="font-mono text-[13px] font-semibold tabular-nums tracking-[0.02em] text-foreground">
        {code.toUpperCase()}
      </span>
      {name ? <span className="min-w-0 truncate text-muted-foreground">{name}</span> : null}
      {change !== undefined ? (
        <Delta value={change} unit={changeUnit} colourBy={colourBy} reason="No change figure" />
      ) : null}
    </>
  );

  if (href) {
    return (
      <Link href={href} prefetch={false} className={classes}>
        {inner}
      </Link>
    );
  }
  return <span className={classes}>{inner}</span>;
}
