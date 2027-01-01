import Link from "next/link";
import { longDay } from "~/@/lib/uplift/home-day";
import { coverRoom, splitTitle, type Story } from "~/@/lib/uplift/home-story";
import { cx } from "../format";

/** Titles past these many letters are set smaller, and smaller again. */
const LONG = 32;
const LONGER = 90;

/**
 * The place for one story. The tile, its type and its colours are the page's; the story brings
 * its words and, if it has one, its cover, which keeps to its frame.
 */
export function HomeStory({ story }: { story: Story }) {
  const { title, href, date, kind, standfirst, cover } = story;
  const { main, rest = standfirst } = splitTitle(title);
  const room = coverRoom(cover);
  return (
    <Link
      href={href}
      prefetch={false}
      className={cx(
        "sh-at-tile sh-story",
        `is-${room}`,
        main.length > LONGER ? "is-longer" : main.length > LONG && "is-long",
      )}
    >
      {cover && (
        // eslint-disable-next-line @next/next/no-img-element
        <img {...sized(cover.src)} alt="" width={1600} height={900} loading="lazy" decoding="async" />
      )}
      <div>
        <small>
          {kind}, {longDay(date.slice(0, 10))}
        </small>
        <h2>{main}</h2>
        {rest && <p>{rest}</p>}
      </div>
    </Link>
  );
}

/** The optimizer takes only the site's own pictures. */
function sized(src: string) {
  if (!src.startsWith("/")) return { src };
  const at = (width: number) => `/_next/image?url=${encodeURIComponent(src)}&w=${width}&q=75`;
  return {
    src: at(1200),
    srcSet: [640, 828, 1200].map((width) => `${at(width)} ${width}w`).join(", "),
    sizes: "(min-width: 1200px) 572px, (min-width: 700px) 40vw, 100vw",
  };
}
