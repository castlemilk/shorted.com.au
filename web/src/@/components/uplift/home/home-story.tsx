import Link from "next/link";
import { FeaturedStory } from "~/@/components/news/masthead/featured-story";
import { FEATURED, type FeaturedItem } from "~/@/components/news/masthead/featured";
import { Sway } from "./sway";

/**
 * The investigation the site leads with. One with a picture of its own for this place runs across
 * the whole page, on the picture's own ground. Any other has the card it has on the news page.
 */
export function HomeStory({ item = FEATURED[0] }: { item?: FeaturedItem }) {
  if (!item) return null;
  const { wide, headline, href } = item;
  if (!wide) {
    return (
      <div className="sh-wide sh-wm-other">
        <div className="sh-reuse">
          <FeaturedStory item={item} />
        </div>
      </div>
    );
  }
  // The last word stands on a line of its own where there is room for two, and never breaks.
  const last = headline.lastIndexOf(" ") + 1;
  return (
    <section className="sh-wm" style={{ background: wide.ground }} aria-labelledby="home-story">
      <div className="sh-wm-words">
        <h2 id="home-story">
          {headline.slice(0, last)}
          <span>{headline.slice(last)}</span>
        </h2>
        <p>{wide.standfirst}</p>
        <Link href={href} prefetch={false}>
          {wide.action}
        </Link>
      </div>
      <div className="sh-wm-art" aria-hidden>
        {/* Cut to size and compressed by hand: the optimizer would shift its edges off the ground. */}
        <picture>
          <source media="(max-width: 699px)" srcSet={wide.artSmall} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={wide.art} alt="" width={1672} height={941} loading="lazy" decoding="async" />
        </picture>
        <Sway src={wide.sway} />
      </div>
    </section>
  );
}
