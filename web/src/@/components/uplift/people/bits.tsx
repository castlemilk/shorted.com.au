import type { ReactNode } from "react";
import Link from "next/link";
import { kindInfo, registerHref } from "~/@/lib/ownership/kinds";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import type { IconName } from "../icons";
import { Icon, IconTile } from "../primitives";
import { StockLogo } from "../stock-logo";

/** Small parts the ownership, director and politician pages share. No state, so a server page can draw them. */

/** A kind of holder: its swatch, the one the charts use, and its name. */
export function KindTag({ kind }: { kind: string }) {
  const { label, swatch } = kindInfo(kind);
  return (
    <span className="sh-people-kind">
      <i className={swatch} aria-hidden />
      {label}
    </span>
  );
}

/** A company in an ownership table. It opens the company's register, not its price page. */
export function RegisterCell({ code, name }: { code: string; name?: string }) {
  return (
    <Link href={registerHref(code)} prefetch={false} className="sh-stockcell">
      <StockLogo code={code} size={28} />
      <span className="sh-stockcell-text">
        <b>{code}</b>
        {name && <span>{name}</span>}
      </span>
    </Link>
  );
}

/** The document a row was read from. Nothing when its stored address is not http(s). */
export function SourceIcon({ url, label }: { url: string; label: string }) {
  const href = safeExternalHref(url);
  if (!href) return null;
  return (
    <a className="sh-people-asx" href={href} target="_blank" rel="noopener noreferrer" aria-label={label}>
      <Icon name="external" size={16} />
    </a>
  );
}

/** The rest of a long list. It is in the HTML whether or not it is open. */
export function MoreRows({ total, limit, rest }: { total: number; limit: number; rest: ReactNode }) {
  if (total <= limit) return null;
  return (
    <details className="sh-people-more">
      <summary>
        <span className="is-shut">{`Show all ${total}`}</span>
        <span className="is-open">{`Showing all ${total}`}</span>
      </summary>
      <div>{rest}</div>
    </details>
  );
}

export interface PageTile {
  href: string;
  title: string;
  body: ReactNode;
  icon: IconName;
  count?: string;
}

/** The pages below a hub. */
export function PageTiles({ label, tiles }: { label: string; tiles: readonly PageTile[] }) {
  return (
    <nav aria-label={label}>
      <ul className="sh-people-tiles">
        {tiles.map(({ href, title, body, icon, count }) => (
          <li key={title} className="sh-card">
            <IconTile name={icon} />
            <h3>
              <Link href={href} prefetch={false}>
                {title}
              </Link>
              {count && <span className="sh-people-count">{count}</span>}
            </h3>
            <p>{body}</p>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** One of the current site's charts in a card, its title a link to the page that holds it in full. */
export function Pane({ id, title, href, children }: { id: string; title: string; href?: string; children: ReactNode }) {
  return (
    <section className="sh-card sh-people-pane" aria-labelledby={id}>
      <h2 id={id}>
        {href ? (
          <Link href={href} prefetch={false}>
            {title}
            <Icon name="arrow-right" size={18} />
          </Link>
        ) : (
          title
        )}
      </h2>
      {children}
    </section>
  );
}
