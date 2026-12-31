import Link from "next/link";
import { industryLabel } from "~/@/lib/industry-placeholder";
import { longDay, ordinal, type DayMove, type DayStory } from "~/@/lib/uplift/home-day";
import { pictureFor } from "~/@/lib/uplift/home-pictures";
import { cx, signed } from "../format";
import { SearchButton } from "../search/search-button";
import { StockLogo } from "../stock-logo";
import { Climb } from "./climb";
import { TopPicture } from "./top-picture";

const places = ({ from, to }: DayMove) =>
  from === to ? `still ${ordinal(to)}` : `${ordinal(from)} to ${ordinal(to)}`;

/**
 * The top of the home page: the search, and what the newest report changed, over a picture of the
 * leading company's industry. It names its day in the heading and never says "today", because
 * ASIC's reports come out four trading days late. With no story there is still the search.
 */
export function HomeTop({ story }: { story: DayStory | null }) {
  const lead = story?.lead;
  const picture = pictureFor(lead?.industry) ?? "coast";
  return (
    <div className={cx("sh-top", !story && "is-bare")}>
      <TopPicture picture={picture} />
      <span className="sh-top-side" aria-hidden />
      <span className="sh-top-shade" aria-hidden />
      <div className="sh-wide sh-top-in">
        <header className="sh-top-head">
          <div>
            <h1>Australia’s most shorted stocks</h1>
            <p>Official ASIC figures, updated every trading day.</p>
          </div>
          <div className="sh-top-search">
            <SearchButton large />
          </div>
        </header>
        {story && (
          <section className="sh-top-story" aria-labelledby="day-story">
            {story.kind === "incomplete" ? <Incomplete story={story} /> : lead && <Lead story={story} />}
          </section>
        )}
        {story && story.sides.length > 0 && (
          <ul className="sh-top-sides">
            {story.sides.map((side) => (
              <li key={side.code}>
                <Link href={`/shorts/${side.code}`} prefetch={false}>
                  <StockLogo code={side.code} size={40} />
                  <span>
                    <span>{side.label}</span>
                    <b>{side.name}</b>
                    <span className={cx("sh-top-move", side.change > 0 ? "is-up" : "is-down")}>
                      <i aria-hidden>{side.change > 0 ? "▲" : "▼"}</i>
                      <strong className="sh-num">{signed(side.change, 2)}</strong>
                      <small>{places(side)}</small>
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Lead({ story }: { story: DayStory }) {
  const lead = story.lead!;
  const quiet = story.kind === "quiet";
  const passed = lead.passed.length;
  return (
    <>
      <div className="sh-top-lead">
        <h2 id="day-story">
          {quiet ? `A quiet ${longDay(story.date)}` : `What changed on ${longDay(story.date)}`}
        </h2>
        <Link href={`/shorts/${lead.code}`} prefetch={false} className="sh-top-co">
          <StockLogo code={lead.code} size={52} />
          <span>
            <b>{lead.name}</b>
            <span>{industryLabel(lead.industry) || lead.code}</span>
          </span>
        </Link>
        <p className="sh-top-fig sh-num">
          {signed(lead.change, 2)}
          <span> points</span>
        </p>
        <p className="sh-top-say">
          {quiet
            ? `The biggest move in the 100 most shorted since ${longDay(story.since)}.`
            : "The biggest one-day move in the 100 most shorted."}
        </p>
      </div>
      <Climb
        from={lead.from}
        to={lead.to}
        passed={lead.passed}
        up={lead.change > 0}
        label={`${lead.name} was ${ordinal(lead.from)} on ${longDay(story.since)} and ${ordinal(lead.to)} on ${longDay(story.date)}${
          passed ? `, ${lead.change > 0 ? "passing" : "falling below"} ${passed} ${passed === 1 ? "company" : "companies"}` : ""
        }`}
      />
    </>
  );
}

function Incomplete({ story }: { story: DayStory }) {
  const { count, of, way } = story.together!;
  return (
    <div className="sh-top-lead">
      <h2 id="day-story">The {longDay(story.date)} report looks incomplete</h2>
      <p className="sh-top-fig is-words sh-num">
        {count} of {of}
        <span> {way} at once</span>
      </p>
      <p className="sh-top-say">
        {way === "fell"
          ? "That looks like missing filings, not news."
          : "That looks like late filings coming in, not news."}
      </p>
    </div>
  );
}
