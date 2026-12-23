import Link from "next/link";
import { hasStockPage } from "~/@/lib/stock-code";
import { StockLogo } from "../stock-logo";

/**
 * A security in a table row. A report also lists codes that no stock page can serve, such as
 * SGLLV: those are named and not linked, since the link would be a 404.
 */
export function SecurityCell({
  code,
  name,
  tab,
}: {
  code: string;
  name?: string;
  /** Opens this tab of the stock's page instead of its first. */
  tab?: "short-interest";
}) {
  const body = (
    <>
      <StockLogo code={code} size={28} />
      <span className="sh-stockcell-text">
        <b>{code}</b>
        {name && name !== code && <span>{name}</span>}
      </span>
    </>
  );
  return hasStockPage(code) ? (
    <Link
      href={tab ? `/shorts/${code}/${tab}` : `/shorts/${code}`}
      prefetch={false}
      className="sh-stockcell"
    >
      {body}
    </Link>
  ) : (
    <span className="sh-stockcell">{body}</span>
  );
}
