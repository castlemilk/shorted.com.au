import type { ReactNode } from "react";
import Link from "next/link";
import type { DropsFreshness } from "~/@/lib/housing/drops-freshness";
import { cx, isNumber } from "../format";
import type { IconName } from "../icons";
import { Delta, Icon, IconTile, TextLink } from "../primitives";

/** A notice beside the figures it is about. */
export function Notice({
  title,
  tone = "info",
  children,
  testId,
}: {
  title?: string;
  tone?: "info" | "warn";
  children: ReactNode;
  testId?: string;
}) {
  return (
    <div
      className={cx("sh-banner", tone === "warn" && "sh-banner--warn")}
      role={tone === "warn" ? "status" : undefined}
      data-testid={testId}
    >
      <Icon name={tone === "warn" ? "clock" : "info"} size={18} />
      <div>
        {title && <p className="sh-banner-title">{title}</p>}
        <p className="sh-banner-body">{children}</p>
      </div>
    </div>
  );
}

/** The current site's notice for asking-price figures more than three days old, word for word. */
export function StaleNotice({
  freshness,
  scope,
  testId,
}: {
  freshness: DropsFreshness;
  scope: string;
  testId?: string;
}) {
  if (!freshness.stale || !freshness.dataToLabel) return null;
  return (
    <Notice tone="warn" testId={testId}>
      These figures have not been updated for more than three days. Every “last 30 days” count{" "}
      {scope} runs to {freshness.dataToLabel.replace(/^Data to /, "")}, not to today, while the
      listing crawl is interrupted.
    </Notice>
  );
}

/** Said in place of a page's figures: loading, withheld or none yet. */
export function PageNote({
  children,
  testId,
  state,
}: {
  children: ReactNode;
  testId?: string;
  state?: string;
}) {
  return (
    <p className="sh-card sh-pl-note" data-testid={testId} data-empty-state={state}>
      {children}
    </p>
  );
}

export interface LinkTile {
  href: string;
  title: ReactNode;
  body: ReactNode;
  icon?: IconName;
  /** A line above the title. */
  over?: string;
}

/** Ways on from a page, a card each. */
export function LinkTiles({ items, wide }: { items: readonly LinkTile[]; wide?: boolean }) {
  return (
    <ul className={cx("sh-pl-tiles", wide && "is-wide")}>
      {items.map(({ href, title, body, icon, over }) => (
        <li key={href} className="sh-card">
          {icon && <IconTile name={icon} />}
          {over && <p className="sh-pl-over">{over}</p>}
          <h3>
            <Link href={href} prefetch={false}>
              {title}
            </Link>
          </h3>
          <p>{body}</p>
        </li>
      ))}
    </ul>
  );
}

/** A change in a price, or a dash where there is none to show. */
export function Change({
  value,
  decimals = 1,
}: {
  value: number | null | undefined;
  decimals?: number;
}) {
  return isNumber(value) ? (
    <Delta value={value} unit="%" decimals={decimals} of="price" />
  ) : (
    <span className="sh-muted">–</span>
  );
}

export interface RankedRow {
  key: string;
  name: ReactNode;
  href?: string;
  /** Small text under the name. */
  sub?: ReactNode;
  value: ReactNode;
  /** Small text under the value. */
  note?: ReactNode;
}

/** A short list of places in one card: name on the left, its figure on the right. */
export function PlaceList({
  title,
  sub,
  rows,
  numbered,
  more,
}: {
  title: ReactNode;
  sub?: ReactNode;
  rows: readonly RankedRow[];
  numbered?: boolean;
  more?: { href: string; label: string };
}) {
  if (rows.length === 0) return null;
  const items = rows.map(({ key, name, href, sub: under, value, note }) => (
    <li key={key}>
      <span className="sh-pl-name">
        {href ? (
          <Link href={href} prefetch={false}>
            {name}
          </Link>
        ) : (
          name
        )}
        {under && <small>{under}</small>}
      </span>
      <span className="sh-pl-value sh-num">
        {value}
        {note && <small>{note}</small>}
      </span>
    </li>
  ));
  return (
    <section className="sh-card sh-pl-list">
      <div>
        <h3>{title}</h3>
        {sub && <p>{sub}</p>}
      </div>
      {numbered ? <ol>{items}</ol> : <ul>{items}</ul>}
      {more && <TextLink href={more.href}>{more.label}</TextLink>}
    </section>
  );
}

/** Bars either side of zero, longest rise first as given. The sign is in the figure too. */
export function SignedBars({
  label,
  items,
}: {
  label: string;
  items: readonly { key: string; name: ReactNode; value: number }[];
}) {
  const most = Math.max(...items.map(({ value }) => Math.abs(value)), 0) || 1;
  const below = Math.max(...items.map(({ value }) => -value), 0) / most;
  const above = Math.max(...items.map(({ value }) => value), 0) / most;
  const zero = (below / (below + above || 1)) * 100;
  return (
    <ul className="sh-pl-signed" aria-label={label}>
      {items.map(({ key, name, value }) => {
        const length = (Math.abs(value) / most / (below + above || 1)) * 100;
        return (
          <li key={key}>
            <span>{name}</span>
            <span className="sh-pl-signed-track" aria-hidden>
              <i style={{ left: `${zero}%` }} />
              <b
                className={value < 0 ? "is-down" : undefined}
                style={{ left: `${value < 0 ? zero - length : zero}%`, width: `${length}%` }}
              />
            </span>
            <Delta value={value} unit="%" decimals={1} of="price" />
          </li>
        );
      })}
    </ul>
  );
}

/** Names and values, as a definition list in one card. */
export function Facts({
  items,
  columns,
  foot,
}: {
  items: readonly { label: ReactNode; value: ReactNode; note?: ReactNode }[];
  /** Side by side where there is room. */
  columns?: boolean;
  foot?: ReactNode;
}) {
  if (items.length === 0) return null;
  return (
    <div className="sh-card sh-pl-facts-card">
      <dl className={cx("sh-pl-facts", columns && "is-cols")}>
        {items.map(({ label, value, note }, index) => (
          <div key={typeof label === "string" ? label : index}>
            <dt>{label}</dt>
            <dd>
              {value}
              {note && <small>{note}</small>}
            </dd>
          </div>
        ))}
      </dl>
      {foot && <p className="sh-pl-foot">{foot}</p>}
    </div>
  );
}

/** Where the figures come from, at the end of a page. */
export function Sources({ children }: { children: ReactNode }) {
  return <p className="sh-pl-sources">{children}</p>;
}

/** Bars with a second figure marked on each, both on one scale from zero. */
export function MarkedBars({
  label,
  markLabel,
  items,
  format,
}: {
  label: string;
  /** What the mark on a bar is. */
  markLabel: string;
  items: readonly { key: string; name: ReactNode; value: number; mark?: number }[];
  format: (value: number) => string;
}) {
  const top = Math.max(...items.flatMap(({ value, mark }) => [value, mark ?? 0]), 0) || 1;
  const at = (value: number) => `${((value / top) * 100).toFixed(1)}%`;
  return (
    <ul className="sh-hbars sh-pl-marked" aria-label={label}>
      {items.map(({ key, name, value, mark }, index) => (
        <li key={key} className={cx("sh-hbar", index === 0 && "is-hl")}>
          <span className="sh-hbar-label">{name}</span>
          <span className="sh-hbar-track" aria-hidden>
            <span className="sh-hbar-fill" style={{ width: at(value) }} />
            {isNumber(mark) && <span className="sh-hbar-mark" style={{ left: at(mark) }} />}
          </span>
          <span className="sh-hbar-val sh-num">
            {format(value)}
            {isNumber(mark) && (
              <span className="sh-visually-hidden">
                , {markLabel} {format(mark)}
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Links on from a page, in named groups. A group with none is left out. */
export function LinkGroups({
  groups,
}: {
  groups: readonly { title: string; links: readonly { href: string; label: ReactNode }[] }[];
}) {
  return (
    <div className="sh-pl-related">
      {groups.map(
        ({ title, links }) =>
          links.length > 0 && (
            <div key={title}>
              <h3>{title}</h3>
              <ul className="sh-pl-links">
                {links.map(({ href, label }) => (
                  <li key={href}>
                    <Link className="sh-lnk" href={href} prefetch={false}>
                      {label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ),
      )}
    </div>
  );
}
