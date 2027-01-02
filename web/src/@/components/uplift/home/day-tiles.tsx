import Link from "next/link";
import { linePath, lineUp } from "~/@/lib/uplift/home-lines";
import { DAY_TOP, type Day, type DaySlot, type NamedIndustry, type WeekMove } from "~/@/lib/uplift/read-the-day";
import { cx, fixed, signed } from "../format";
import { SearchButton } from "../search/search-button";
import { StockLogo } from "../stock-logo";
import { MovingPicture } from "./moving-picture";

/** A headline past this many letters is set smaller. */
const LONG = 52;
const LOGOS = 6;
const COUNTS =
  "No One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen Twenty".split(
    " ",
  );

/**
 * The top of the home page: what the newest report says, with the search in the same tile, and
 * beside it the industries it names. Without a report there is still the title and the search.
 */
export function DayTiles({ day, hasLead }: { day: Day | null; hasLead: boolean }) {
  const [first, second] = day?.slots ?? [];
  return (
    <>
      <section
        className={cx(
          "sh-at-tile sh-at-open",
          !day && "is-bare",
          day && day.headline.length > LONG && "is-long",
          !first && "is-whole",
        )}
        aria-labelledby="home-title"
      >
        <h1 id="home-title">Australia’s most shorted stocks</h1>
        {day && <p className="sh-at-say">{day.headline}</p>}
        <div className="sh-at-search">
          <SearchButton large />
        </div>
      </section>
      {first && <Slot slot={first} first />}
      {second && <Slot slot={second} whole={!hasLead} />}
    </>
  );
}

function Slot({ slot, first, whole }: { slot: DaySlot; first?: boolean; whole?: boolean }) {
  const place = cx(first ? "is-first" : "is-second", whole && "is-whole");
  return slot.kind === "industry" ? (
    <Industry industry={slot.industry} place={place} first={first} />
  ) : (
    <Move move={slot.move} place={place} />
  );
}

/** An industry, over its picture. One without a picture has its companies' logos in its place. */
function Industry({
  industry: { slug, word, picture, codes },
  place,
  first,
}: {
  industry: NamedIndustry;
  place: string;
  first?: boolean;
}) {
  return (
    <Link
      href={`/themes/${slug}`}
      prefetch={false}
      className={cx("sh-at-tile sh-at-place", place, !picture && "is-plain")}
    >
      {picture && <MovingPicture name={picture} first={first} />}
      <span className="sh-at-logos">
        {codes.slice(0, LOGOS).map((code) => (
          <StockLogo key={code} code={code} size={picture ? 44 : 112} />
        ))}
      </span>
      <div className="sh-at-name">
        <h2>{word[0]!.toUpperCase() + word.slice(1)}</h2>
        <small>
          {COUNTS[codes.length]} of the {DAY_TOP} most shorted
        </small>
      </div>
    </Link>
  );
}

/** The line goes back a month, and its last week is the one that the figure is for. */
const SHOWN_DAYS = 31;

/** The week's biggest rise or fall, for a tile that has no industry to show. */
function Move({ move: { row, points, since }, place }: { move: WeekMove; place: string }) {
  const up = points > 0;
  const { days, values } = row.series;
  const first = days.findIndex((day) => day >= days.at(-1)! - SHOWN_DAYS);
  const { xs, ys } = lineUp(values.slice(first), days.slice(first));
  const last = xs.length - 1;
  const from = since - first;
  return (
    <Link
      href={`/shorts/${row.code}`}
      prefetch={false}
      className={cx("sh-at-tile sh-at-move", place, up ? "is-up" : "is-down")}
    >
      <h2>Biggest {up ? "rise" : "fall"} this week</h2>
      <span className="sh-at-by">
        {signed(points, 2)} <small>points</small>
      </span>
      <span className="sh-at-line" aria-hidden>
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          <path className="is-before" d={linePath(xs.slice(0, from + 1), ys.slice(0, from + 1))} />
          <path d={linePath(xs.slice(from), ys.slice(from))} />
        </svg>
        {[from, last].map((point) => (
          <i key={point} style={{ left: `${xs[point]}%`, top: `${ys[point]}%` }} />
        ))}
      </span>
      <span className="sh-at-co">
        <StockLogo code={row.code} size={52} />
        <span>
          <b>{row.name}</b>
          <small>{fixed(row.pct, 2)}% sold short</small>
        </span>
      </span>
    </Link>
  );
}
