"use client";

import { useEffect, useState } from "react";
import Link, { useLinkStatus } from "next/link";
import { LATEST_KINDS, type LatestKind, type LatestRow } from "~/@/lib/uplift/home-latest";
import { HOME_ART } from "~/@/lib/uplift/home-pictures";
import { cx, shortDate } from "../format";
import { AccountOffer, PremiumOffer } from "../offers";
import { useKept } from "../page/use-kept";
import { Icon, TextLink } from "../primitives";
import { StockLogo } from "../stock-logo";

const WAYS: Record<LatestKind, { href: string; label: string }[]> = {
  News: [{ href: "/news", label: "All news" }],
  Reports: [
    { href: "/reports", label: "All reports" },
    { href: "/methodology", label: "How Shorted reads the ASIC report" },
  ],
  Articles: [{ href: "/blog", label: "All articles" }],
};
const MOVES = { href: "/market-moves", label: "All market moves" };
const SAY_AFTER_MS = 400;

/**
 * News, reports and articles in one list by day. Every row is in the page, for a reader without
 * script and for a search engine; the buttons hide those of another kind.
 */
export function LatestList({ rows }: { rows: LatestRow[] }) {
  const [chosen, setChosen] = useKept<"All" | LatestKind>("latest", "All");
  const kinds = LATEST_KINDS.filter((kind) => rows.some((row) => row.kind === kind));
  // A kind that could not be read since the visitor chose it has no button any more.
  const view = chosen !== "All" && kinds.includes(chosen) ? chosen : "All";
  if (rows.length === 0) return null;
  const shown = (row: LatestRow) => (view === "All" ? row.mixed : row.kind === view);
  const ways =
    view === "All" ? [] : view === "News" && rows.some((row) => row.move) ? [...WAYS.News, MOVES] : WAYS[view];
  let day = "";
  return (
    <section className="sh-lt" aria-labelledby="latest">
      <div className="sh-lt-side">
        <h2 id="latest">The latest</h2>
        {kinds.length > 1 && (
          <div className="sh-lt-pick" role="group" aria-label="Show">
            {(["All", ...kinds] as const).map((kind) => (
              <button key={kind} type="button" aria-pressed={kind === view} onClick={() => setChosen(kind)}>
                {kind}
              </button>
            ))}
          </div>
        )}
        <Offer className="is-beside" />
      </div>
      <div>
        <ol className="sh-lt-list">
          {rows.map((row) => {
            const hidden = !shown(row);
            const sameDay = !hidden && row.day === day;
            if (!hidden) day = row.day;
            return <Row key={row.key} row={row} hidden={hidden} sameDay={sameDay} newest={rows[0]!.day} />;
          })}
        </ol>
        {ways.length > 0 && (
          <p className="sh-lt-more">
            {ways.map(({ href, label }) => (
              <TextLink key={href} href={href}>
                {label}
              </TextLink>
            ))}
          </p>
        )}
        <Offer className="is-under" />
      </div>
    </section>
  );
}

const ELEVEN_MONTHS = 335 * 86_400_000;

function Row({
  row,
  hidden,
  sameDay,
  newest,
}: {
  row: LatestRow;
  hidden: boolean;
  sameDay: boolean;
  newest: string;
}) {
  const [opening, setOpening] = useState(false);
  const withYear = Date.parse(newest) - Date.parse(row.day) > ELEVEN_MONTHS;
  return (
    <li hidden={hidden} className={cx(opening && "is-opening")}>
      <time dateTime={row.day} className={cx(sameDay && "is-same")}>
        {shortDate(row.day, withYear)}
      </time>
      <div className="sh-lt-words">
        {row.external ? (
          <a href={row.href} target="_blank" rel="noopener noreferrer">
            {row.title}
            <span className="sh-visually-hidden"> (opens in a new tab)</span>
          </a>
        ) : (
          <Link href={row.href} prefetch={false}>
            {row.title}
            <Pending onLong={setOpening} />
          </Link>
        )}
        <p>
          <span>{opening ? "Opening" : row.from}</span>
          {row.priceSensitive && <span className="sh-lt-hot">Price sensitive</span>}
        </p>
      </div>
      <Picture row={row} />
    </li>
  );
}

/** Tells the row when the page it leads to takes its time. */
function Pending({ onLong }: { onLong: (long: boolean) => void }) {
  const { pending } = useLinkStatus();
  useEffect(() => {
    if (!pending) return;
    const timer = setTimeout(() => onLong(true), SAY_AFTER_MS);
    return () => {
      clearTimeout(timer);
      onLong(false);
    };
  }, [pending, onLong]);
  return null;
}

/** The article's own picture, or the landscape of a company's industry, with its logo on it. */
function Picture({ row: { image, picture, code } }: { row: LatestRow }) {
  return (
    <span className="sh-lt-pic" aria-hidden>
      <span>
        {image ? (
          <Art
            src={optimized(image, 256)}
            srcSet={image.startsWith("/") ? `${optimized(image, 256)} 1x, ${optimized(image, 640)} 2x` : undefined}
          />
        ) : picture ? (
          <>
            <Art className="sh-art-night" src={`${HOME_ART}/thumbs/${picture}-night.webp`} />
            <Art className="sh-art-dawn" src={`${HOME_ART}/thumbs/${picture}-dawn.webp`} />
          </>
        ) : (
          !code && <Icon name="news" size={24} />
        )}
      </span>
      {code && <StockLogo code={code} size={44} />}
    </span>
  );
}

const optimized = (image: string, width: 256 | 640) =>
  image.startsWith("/") ? `/_next/image?url=${encodeURIComponent(image)}&w=${width}&q=70` : image;

function Art(props: { src: string; srcSet?: string; className?: string }) {
  return (
    // Cut to size already, or by the optimizer above: next/image would only add its code here.
    // eslint-disable-next-line @next/next/no-img-element
    <img {...props} alt="" width={212} height={100} loading="lazy" decoding="async" />
  );
}

/** One line, by who is looking: a guest, a member, and nothing for one who has Premium. */
function Offer({ className }: { className: string }) {
  return (
    <PremiumOffer>
      <p className={cx("sh-lt-offer", className)}>
        <Icon name="alert" size={20} />
        <span>
          Get an email the day a position moves. <TextLink href="/pricing">See Premium</TextLink>
          <AccountOffer instead=".">
            , or <TextLink href="/signin?callbackUrl=%2F">sign in free</TextLink> to save stocks.
          </AccountOffer>
        </span>
      </p>
    </PremiumOffer>
  );
}
