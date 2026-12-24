import Link from "next/link";
import type { StockHeadline } from "~/app/actions/getStockNews";
import { safeExternalHref } from "~/@/lib/safe-external-href";

/** Headlines about a theme's stocks. One whose address is not safe to follow is shown as text. */
export function ThemeNews({ items }: { items: readonly (StockHeadline & { code: string })[] }) {
  return (
    <ul className="sh-rows">
      {items.map((item) => {
        const href = safeExternalHref(item.url);
        return (
          <li key={`${item.code}-${item.id || item.url}`} className="sh-rows-item">
            <span className="sh-rows-main">
              {href ? (
                <a className="sh-rows-title" href={href} target="_blank" rel="noopener noreferrer">
                  {item.headline}
                </a>
              ) : (
                <span className="sh-rows-title">{item.headline}</span>
              )}
              <span className="sh-rows-meta">
                <Link href={`/shorts/${item.code}`} prefetch={false} className="sh-lnk">
                  {item.code}
                </Link>
                {item.source && ` · ${item.source}`}
                {item.publishedAtIso && (
                  <>
                    {" · "}
                    <time dateTime={item.publishedAtIso}>
                      {new Date(item.publishedAtIso).toLocaleDateString("en-AU", {
                        day: "numeric",
                        month: "short",
                        year: "numeric",
                      })}
                    </time>
                  </>
                )}
              </span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
