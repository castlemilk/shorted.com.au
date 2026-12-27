import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";
import { getSectorImagePath } from "~/@/lib/sector-images";
import { cx, signed } from "./format";
import { ICONS, type IconName } from "./icons";

/**
 * The uplift's small building blocks. No state and no effects, so a server component can
 * render them without shipping any of this to the browser. Styles: `styles/uplift/base.css`.
 */

export function Icon({
  name,
  size = 20,
  label,
  className,
}: {
  name: IconName;
  size?: number;
  /** Set it only when the icon is the whole message; otherwise it is decoration. */
  label?: string;
  className?: string;
}) {
  return (
    <svg
      className={cx("sh-icon", className)}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      dangerouslySetInnerHTML={{ __html: ICONS[name] }}
    />
  );
}

/** The bear mark and the word. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span
      className="sh-logo"
      style={{ "--sh-logo": `${size}px` } as React.CSSProperties}
    >
      <svg
        className="sh-logo-mark"
        viewBox="0 0 100 100"
        width={size}
        height={size}
        aria-hidden
        strokeLinejoin="round"
      >
        <g fill="#FF4D2E" stroke="#FF4D2E" strokeWidth={3}>
          <path d="M9 22 L22 12 L33 22 L20 33 Z" />
          <path d="M91 22 L78 12 L67 22 L80 33 Z" />
          <path d="M24 20 H76 L91 36 L96 56 L84 74 L64 91 H36 L16 74 L4 56 L9 36 Z" />
        </g>
        <g fill="#F5F3EF" stroke="#F5F3EF" strokeWidth={1.5}>
          <path d="M25 44 L41 50 L31 53 Z" />
          <path d="M75 44 L59 50 L69 53 Z" />
          <path d="M38 58 H62 L71 72 L62 89 H38 L29 72 Z" />
        </g>
        <path d="M42 64 H58 L50 75 Z" fill="#0E0E10" stroke="#0E0E10" strokeWidth={3} />
      </svg>
      <span className="sh-logo-word">shorted</span>
    </span>
  );
}

type ButtonLook = {
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md" | "lg";
  icon?: IconName;
  iconRight?: IconName;
  children?: ReactNode;
  className?: string;
};

function buttonParts({
  variant = "secondary",
  size = "md",
  icon,
  iconRight,
  children,
  className,
}: ButtonLook) {
  const px = size === "sm" ? 16 : 18;
  return {
    className: cx(
      "sh-btn",
      `sh-btn--${variant}`,
      `sh-btn--${size}`,
      !children && "sh-btn--icon",
      className,
    ),
    content: (
      <>
        {icon && <Icon name={icon} size={px} />}
        {children && <span>{children}</span>}
        {iconRight && <Icon name={iconRight} size={px} />}
      </>
    ),
  };
}

export function Button({
  variant,
  size,
  icon,
  iconRight,
  children,
  className,
  type = "button",
  ...rest
}: ButtonLook & Omit<ComponentProps<"button">, keyof ButtonLook>) {
  const look = buttonParts({ variant, size, icon, iconRight, children, className });
  return (
    <button type={type} {...rest} className={look.className}>
      {look.content}
    </button>
  );
}

export function ButtonLink({
  variant,
  size,
  icon,
  iconRight,
  children,
  className,
  ...rest
}: ButtonLook & Omit<ComponentProps<typeof Link>, keyof ButtonLook>) {
  const look = buttonParts({ variant, size, icon, iconRight, children, className });
  return (
    <Link prefetch={false} {...rest} className={look.className}>
      {look.content}
    </Link>
  );
}

/** A link in running text. */
export function TextLink({ className, children, ...rest }: ComponentProps<typeof Link>) {
  return (
    <Link prefetch={false} {...rest} className={cx("sh-lnk", className)}>
      {children}
    </Link>
  );
}

/**
 * A change. Short interest reads red when it rises and green when it falls; a price is the
 * other way round. The arrow and the sign say the same, so colour is never alone.
 */
export function Delta({
  value,
  unit = " pp",
  decimals = 2,
  of = "short",
}: {
  value: number;
  unit?: string;
  decimals?: number;
  of?: "short" | "price";
}) {
  const text = signed(value, decimals);
  const rising = text.startsWith("+");
  const falling = text.startsWith("−");
  const tone = !rising && !falling ? "flat" : rising === (of === "short") ? "bear" : "bull";
  return (
    <span className={cx("sh-delta", `sh-delta--${tone}`)}>
      <span aria-hidden className="sh-delta-glyph">
        {rising ? "▲" : falling ? "▼" : "▬"}
      </span>
      <span className="sh-num">
        {text}
        {unit}
      </span>
    </span>
  );
}

/** Where a change cannot be compared, and why. */
export function NotComparable({ note }: { note: string }) {
  return (
    <abbr className="sh-nc" title={note}>
      n/c
    </abbr>
  );
}

export function IconTile({
  name,
  size = "md",
  tone = "neutral",
}: {
  name: IconName;
  size?: "sm" | "md" | "lg";
  tone?: "neutral" | "coral";
}) {
  const px = { sm: 16, md: 20, lg: 26 }[size];
  return (
    <span className={cx("sh-itile", `sh-itile--${size}`, `sh-itile--${tone}`)} aria-hidden>
      <Icon name={name} size={px} />
    </span>
  );
}

/** The site's own picture for an industry. */
export function SectorIcon({ industry, size = 24 }: { industry: string; size?: number }) {
  return (
    // A 256px file already sized for this; the optimizer would add a request and save nothing.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="sh-sector"
      src={getSectorImagePath(industry)}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.26) }}
    />
  );
}

export function Kicker({ children }: { children: ReactNode }) {
  return <p className="sh-kicker">{children}</p>;
}

/** A titled part of a page, with one optional action beside the title. */
export function Section({
  id,
  title,
  sub,
  action,
  children,
}: {
  id: string;
  title: ReactNode;
  sub?: ReactNode;
  action?: { href: string; label: string };
  children: ReactNode;
}) {
  return (
    <section className="sh-section" aria-labelledby={id}>
      <div className="sh-section-head">
        <div>
          <h2 id={id}>{title}</h2>
          {sub && <p className="sh-section-sub">{sub}</p>}
        </div>
        {action && (
          <ButtonLink href={action.href} variant="secondary" iconRight="arrow-right">
            {action.label}
          </ButtonLink>
        )}
      </div>
      {children}
    </section>
  );
}

export function ChartCard({
  id,
  title,
  sub,
  tools,
  foot,
  children,
}: {
  id: string;
  title: ReactNode;
  sub?: ReactNode;
  tools?: ReactNode;
  foot?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="sh-card sh-chartcard" aria-labelledby={id}>
      <div className="sh-chartcard-head">
        <div>
          <h2 id={id} className="sh-chartcard-title">
            {title}
          </h2>
          {sub && <p className="sh-chartcard-sub">{sub}</p>}
        </div>
        {tools}
      </div>
      {children}
      {foot && <p className="sh-chartcard-foot">{foot}</p>}
    </section>
  );
}

export interface Figure {
  label: string;
  value: ReactNode;
  unit?: string;
  sub?: ReactNode;
  href?: string;
}

/** More than a third of a phone's width holds: a price of a million, or a date. */
const isLongFigure = (value: ReactNode, unit: ReactNode) =>
  (typeof value === "string" || typeof value === "number") &&
  `${value}${typeof unit === "string" ? unit : ""}`.length > 6;

/** Key figures in one card, split by hairlines: four to a row, two by two on a phone. */
export function FigureStrip({ label, items }: { label: string; items: Figure[] }) {
  const columns = Math.min(items.length, 4);
  return (
    <section
      className="sh-figs sh-figs--cols sh-figs--dense"
      data-cols={columns}
      data-long={items.some(({ value, unit }) => isLongFigure(value, unit)) || undefined}
      style={{ "--figs-cols": columns } as React.CSSProperties}
      aria-label={label}
    >
      {items.map((item) => {
        const body = (
          <>
            <span className="sh-fig-label">{item.label}</span>
            <span className="sh-fig-value">
              {item.value}
              {item.unit && <span className="sh-fig-unit">{item.unit}</span>}
            </span>
            <span className="sh-fig-sub">{item.sub}</span>
          </>
        );
        return item.href ? (
          <Link key={item.label} href={item.href} prefetch={false} className="sh-fig sh-fig--link">
            {body}
          </Link>
        ) : (
          <div key={item.label} className="sh-fig">
            {body}
          </div>
        );
      })}
    </section>
  );
}

export interface RowItem {
  key: string;
  title: ReactNode;
  href: string;
  /** Opens the publisher's own page in a new tab. */
  external?: boolean;
  meta?: ReactNode;
  lead?: ReactNode;
  trail?: ReactNode;
}

/** Links in one card, a row each. */
export function RowList({ label, rows }: { label: string; rows: RowItem[] }) {
  return (
    <ul className="sh-rows" aria-label={label}>
      {rows.map((row) => (
        <li key={row.key} className="sh-rows-item">
          {row.lead && <span className="sh-rows-lead sh-rows-lead--mark">{row.lead}</span>}
          <span className="sh-rows-main">
            {row.external ? (
              <a className="sh-rows-title" href={row.href} target="_blank" rel="noopener noreferrer">
                {row.title}
              </a>
            ) : (
              <Link className="sh-rows-title" href={row.href} prefetch={false}>
                {row.title}
              </Link>
            )}
            {row.meta && <span className="sh-rows-meta">{row.meta}</span>}
          </span>
          {row.trail && <span className="sh-rows-trail">{row.trail}</span>}
        </li>
      ))}
    </ul>
  );
}

/** A native details element: the text is in the HTML whether or not it is open. */
export function Disclosure({
  title,
  meta,
  open,
  children,
}: {
  title: ReactNode;
  meta?: ReactNode;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details className="sh-disc" open={open}>
      <summary className="sh-disc-sum">
        <span className="sh-disc-title">{title}</span>
        {meta && <span className="sh-disc-meta">{meta}</span>}
        <Icon name="chevron-down" size={18} />
      </summary>
      <div className="sh-disc-body">{children}</div>
    </details>
  );
}

/** Closes a page: a heading on the left, one paragraph and an action on the right. */
export function Callout({
  kicker,
  title,
  children,
}: {
  kicker: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="sh-callout">
      <div className="sh-callout-head">
        <Kicker>{kicker}</Kicker>
        <h2>{title}</h2>
      </div>
      <div className="sh-callout-body">{children}</div>
    </section>
  );
}
