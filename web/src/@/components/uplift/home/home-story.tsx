import Link from "next/link";
import { FEATURED, type FeaturedItem } from "~/@/components/news/masthead/featured";
import { cx } from "../format";

/** A title past this many letters is set smaller. */
const LONG = 32;

/**
 * The story the site leads with: whichever stands first in FEATURED. One with a picture drawn
 * for the width of the page runs across it, on the picture's own ground. One with an ordinary
 * picture has it beside the words, and one without has the words alone.
 */
export function HomeStory({ item = FEATURED[0] }: { item?: FeaturedItem }) {
  if (!item) return null;
  const { headline, href, image, wide } = item;
  return (
    <section
      className={cx("sh-story", wide ? "is-wide" : image && "has-picture", headline.length > LONG && "is-long")}
      style={wide && { background: wide.ground }}
      aria-labelledby="home-story"
    >
      <div className="sh-story-words">
        <h2 id="home-story">{headline}</h2>
        {(wide?.standfirst ?? item.standfirst) && <p>{wide?.standfirst ?? item.standfirst}</p>}
        <Link href={href} prefetch={false}>
          {wide?.action ?? "Read the story"}
        </Link>
      </div>
      {wide ? (
        // Cut to size and compressed by hand: the optimizer would shift its edges off the ground.
        <picture className="sh-story-art">
          <source media="(max-width: 699px)" srcSet={wide.artSmall} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={wide.art} alt="" width={1672} height={941} loading="lazy" />
        </picture>
      ) : (
        image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="sh-story-pic" src={optimized(image)} alt="" width={1200} height={675} loading="lazy" />
        )
      )}
    </section>
  );
}

/** The optimizer takes only the site's own pictures. */
const optimized = (image: string) =>
  image.startsWith("/") ? `/_next/image?url=${encodeURIComponent(image)}&w=1200&q=75` : image;
