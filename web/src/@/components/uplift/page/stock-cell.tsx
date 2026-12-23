import Link from "next/link";
import { StockLogo } from "../stock-logo";

/** A company in a table row: logo, code and name, one link. */
export function StockCell({ code, name }: { code: string; name?: string }) {
  return (
    <Link href={`/shorts/${code}`} prefetch={false} className="sh-stockcell">
      <StockLogo code={code} size={28} />
      <span className="sh-stockcell-text">
        <b>{code}</b>
        {name && <span>{name}</span>}
      </span>
    </Link>
  );
}
