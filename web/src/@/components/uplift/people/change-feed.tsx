import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "../primitives";

export interface FeedEntry {
  key: string;
  date: string;
  added: boolean;
  member?: { slug: string; name: string };
  /** What was declared, in the register's words. */
  body: ReactNode;
}

/**
 * Entries that came into or left the register. Both marks have the same ink: a removal can mean
 * an asset was disposed of, a declaration was corrected, or the member left parliament.
 */
export function ChangeFeed({ label, entries }: { label: string; entries: readonly FeedEntry[] }) {
  return (
    <ul className="sh-people-feed" aria-label={label}>
      {entries.map(({ key, date, added, member, body }) => (
        <li key={key}>
          <span className="sh-people-when">
            <span className="sh-num">{date}</span>
            <span>
              <Icon name={added ? "arrow-right" : "arrow-left"} size={12} />
              {added ? "added" : "removed"}
            </span>
          </span>
          <span className="sh-kept">
            {member && (
              <>
                <Link href={`/politicians/${member.slug}`} prefetch={false}>
                  {member.name}
                </Link>{" "}
                ·{" "}
              </>
            )}
            {body}
          </span>
        </li>
      ))}
    </ul>
  );
}
