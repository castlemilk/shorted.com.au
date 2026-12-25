import Link from "next/link";
import {
  POLITICIANS_SECTIONS,
  type PoliticiansSectionKey,
} from "~/@/components/politicians/explorer/section-nav";

/** The pages of the politicians section. A member's page passes no `active`: it is none of them. */
export function PoliticsNav({ active }: { active?: PoliticiansSectionKey }) {
  return (
    <nav className="sh-people-nav" aria-label="Parliament's Portfolio sections">
      <ul>
        {POLITICIANS_SECTIONS.map(({ key, href, label }) => (
          <li key={key}>
            <Link href={href} prefetch={false} aria-current={key === active ? "page" : undefined}>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
