import type { ReactNode } from "react";
import Link from "next/link";
import { Kicker } from "../primitives";
import { SectionPicture, type SectionArt } from "./section-picture";

/** The top of a redrawn page: where it sits, its name, one line on it, and what to do there. */
export function PageHead({
  crumbs,
  kicker,
  title,
  mark,
  lead,
  actions,
  art,
}: {
  /** The pages above this one; the last is the page itself. */
  crumbs?: readonly { label: string; href?: string }[];
  kicker?: string;
  title: ReactNode;
  /** A logo or sector icon beside the title. */
  mark?: ReactNode;
  lead?: ReactNode;
  actions?: ReactNode;
  /** The section's own picture, on the first page of a section only. */
  art?: SectionArt;
}) {
  const head = (
    <header className="sh-phead">
      {crumbs && (
        <nav className="sh-phead-crumbs" aria-label="Breadcrumb">
          {crumbs.map(({ label, href }, index) => (
            <span key={label}>
              {index > 0 && <span aria-hidden>/ </span>}
              {href ? (
                <Link href={href} prefetch={false}>
                  {label}
                </Link>
              ) : (
                <span aria-current="page">{label}</span>
              )}
            </span>
          ))}
        </nav>
      )}
      {kicker && <Kicker>{kicker}</Kicker>}
      <div className="sh-phead-row">
        <div className="sh-phead-title">
          {mark}
          <h1>{title}</h1>
        </div>
        {actions && <div className="sh-phead-actions">{actions}</div>}
      </div>
      {lead && <p className="sh-phead-lead">{lead}</p>}
    </header>
  );
  if (!art) return head;
  return (
    <div className="sh-phead-hero">
      {head}
      <SectionPicture art={art} />
    </div>
  );
}
