import Link from "next/link";

export interface RelatedGroup {
  title: string;
  links: readonly { href: string; label: string }[];
}

/** Columns of links to the pages near this one. A group with none is left out. */
export function Related({ groups }: { groups: readonly RelatedGroup[] }) {
  return (
    <nav className="sh-related" aria-label="Related pages">
      {groups
        .filter(({ links }) => links.length > 0)
        .map(({ title, links }) => (
          <div key={title}>
            <h2>{title}</h2>
            <ul>
              {links.map(({ href, label }) => (
                <li key={href}>
                  <Link href={href} prefetch={false}>
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
    </nav>
  );
}
