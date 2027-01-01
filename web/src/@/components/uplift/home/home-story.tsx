import Link from "next/link";
import { FeaturedStory } from "~/@/components/news/masthead/featured-story";
import { FEATURED, type FeaturedItem } from "~/@/components/news/masthead/featured";
import { SwayingPicture } from "./swaying-picture";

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
      <SwayingPicture art={wide.art} artSmall={wide.artSmall} sway={wide.sway} />
    </section>
  );
}
