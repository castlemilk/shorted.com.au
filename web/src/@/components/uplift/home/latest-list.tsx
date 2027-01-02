import Link from "next/link";
import type { LatestItem } from "~/@/lib/uplift/home-latest";
import { cx, shortDate } from "../format";
import { TextLink } from "../primitives";

const MORE = [
  { href: "/news", label: "All news" },
  { href: "/reports", label: "Reports" },
  { href: "/blog", label: "Articles" },
  { href: "/market-moves", label: "Market moves" },
];
const ELEVEN_MONTHS = 335 * 86_400_000;

/** News, reports and articles in one short list, newest first. */
export function LatestList({ rows, wide }: { rows: LatestItem[]; wide?: boolean }) {
  if (rows.length === 0) return null;
  const newest = Date.parse(rows[0]!.day);
  return (
    <section className={cx("sh-at-tile sh-lt", wide && "is-wide")} aria-labelledby="latest">
      <h2 id="latest">The latest</h2>
      <ol>
        {rows.map(({ key, title, href, external, from, note, priceSensitive, day }) => (
          <li key={key}>
            {external ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {title}
                <span className="sh-visually-hidden"> (opens in a new tab)</span>
              </a>
            ) : (
              <Link href={href} prefetch={false}>
                {title}
              </Link>
            )}
            <p>
              <span>
                {from}, <time dateTime={day}>{shortDate(day, newest - Date.parse(day) > ELEVEN_MONTHS)}</time>
                {note && `. ${note}`}
              </span>
              {priceSensitive && <span className="is-hot">Price sensitive</span>}
            </p>
          </li>
        ))}
      </ol>
      <p className="sh-at-more">
        {MORE.map(({ href, label }) => (
          <TextLink key={href} href={href}>
            {label}
          </TextLink>
        ))}
      </p>
    </section>
  );
}
